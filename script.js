#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const parser = require('stream-json');
const StreamArray = require('stream-json/streamers/StreamArray');

class JSONToSQLiteConverter {
    constructor() {
        this.inputDir = path.join(__dirname, 'input');
        this.outputDir = path.join(__dirname, 'output');
        this.db = null;
        this.processedCount = 0;
        this.totalCount = 0;
        this.batchSize = 1000; // Process in batches for better performance
        this.currentBatch = [];
        this.schema = new Map(); // Track column names and types
        this.insertStatement = null;
        this.tableName = 'data';
        this.startTime = Date.now();
    }

    /**
     * Extract value from MongoDB-specific formats
     */
    extractValue(value) {
        if (value && typeof value === 'object') {
            // Handle MongoDB types
            if (value.$numberLong) return parseInt(value.$numberLong);
            if (value.$numberInt) return parseInt(value.$numberInt);
            if (value.$numberDouble) return parseFloat(value.$numberDouble);
            if (value.$oid) return value.$oid; // Keep as string
            if (value.$date) return new Date(value.$date).toISOString();
            
            // If it's a regular object, convert to JSON string
            return JSON.stringify(value);
        }
        return value;
    }

    /**
     * Extract column name from field (e.g., "username.value" -> "username")
     */
    getColumnName(fieldName) {
        return fieldName.split('.')[0];
    }

    /**
     * Analyze the first batch of records to determine schema
     */
    analyzeSchema(records) {
        console.log('📊 Analyzing data schema...');
        
        for (const record of records) {
            for (const [key, value] of Object.entries(record)) {
                if (key === '_id') continue; // Skip _id field
                
                const columnName = this.getColumnName(key);
                const extractedValue = this.extractValue(value);
                
                if (!this.schema.has(columnName)) {
                    // Determine SQLite type based on value
                    let sqliteType = 'TEXT';
                    if (typeof extractedValue === 'number') {
                        sqliteType = Number.isInteger(extractedValue) ? 'INTEGER' : 'REAL';
                    } else if (typeof extractedValue === 'boolean') {
                        sqliteType = 'INTEGER'; // SQLite stores booleans as integers
                    }
                    
                    this.schema.set(columnName, sqliteType);
                }
            }
        }
        
        console.log(`📋 Detected ${this.schema.size} columns:`, Array.from(this.schema.keys()).join(', '));
    }

    /**
     * Create SQLite table based on analyzed schema
     */
    createTable() {
        return new Promise((resolve, reject) => {
            const columns = Array.from(this.schema.entries())
                .map(([name, type]) => `${name} ${type}`)
                .join(', ');
            
            const createTableSQL = `
                CREATE TABLE IF NOT EXISTS ${this.tableName} (
                    id INTEGER PRIMARY KEY,
                    ${columns}
                )
            `;
            
            this.db.run(createTableSQL, (err) => {
                if (err) {
                    reject(err);
                } else {
                    console.log('✅ Database table created successfully');
                    
                    // Prepare insert statement
                    const placeholders = Array.from(this.schema.keys()).map(() => '?').join(', ');
                    const columnNames = Array.from(this.schema.keys()).join(', ');
                    const insertSQL = `INSERT INTO ${this.tableName} (${columnNames}) VALUES (${placeholders})`;
                    
                    this.insertStatement = this.db.prepare(insertSQL);
                    resolve();
                }
            });
        });
    }

    /**
     * Process a single record
     */
    processRecord(record) {
        const values = [];
        
        for (const columnName of this.schema.keys()) {
            let value = null;
            
            // Find the value for this column (handle nested keys)
            for (const [key, val] of Object.entries(record)) {
                if (key === '_id') continue;
                
                if (this.getColumnName(key) === columnName) {
                    value = this.extractValue(val);
                    break;
                }
            }
            
            values.push(value);
        }
        
        return values;
    }

    /**
     * Insert batch of records into database
     */
    async insertBatch(batch) {
        return new Promise((resolve, reject) => {
            this.db.serialize(() => {
                this.db.run('BEGIN TRANSACTION');
                
                for (const record of batch) {
                    const values = this.processRecord(record);
                    this.insertStatement.run(values);
                }
                
                this.db.run('COMMIT', (err) => {
                    if (err) {
                        reject(err);
                    } else {
                        this.processedCount += batch.length;
                        this.showProgress();
                        resolve();
                    }
                });
            });
        });
    }

    /**
     * Show progress in terminal
     */
    showProgress() {
        const elapsed = (Date.now() - this.startTime) / 1000;
        const rate = this.processedCount / elapsed;
        const eta = this.totalCount > 0 ? (this.totalCount - this.processedCount) / rate : 0;
        
        const progressBar = this.totalCount > 0 ? 
            `[${this.processedCount}/${this.totalCount}]` : 
            `[${this.processedCount}]`;
        
        const percentage = this.totalCount > 0 ? 
            `(${((this.processedCount / this.totalCount) * 100).toFixed(1)}%)` : '';
        
        process.stdout.write(`\r🚀 Processing: ${progressBar} ${percentage} | Rate: ${rate.toFixed(0)} rec/sec | ETA: ${eta.toFixed(0)}s`);
    }

    /**
     * Count total records in JSON file (first pass)
     */
    async countRecords(filePath) {
        return new Promise((resolve, reject) => {
            console.log('🔍 Counting total records...');
            let count = 0;
            
            const pipeline = fs.createReadStream(filePath, { encoding: 'utf8' })
                .pipe(parser())
                .pipe(new StreamArray());
            
            pipeline.on('data', () => {
                count++;
                if (count % 10000 === 0) {
                    process.stdout.write(`\rCounting: ${count} records...`);
                }
            });
            
            pipeline.on('end', () => {
                console.log(`\n📊 Total records found: ${count}`);
                resolve(count);
            });
            
            pipeline.on('error', reject);
        });
    }

    /**
     * Process JSON file with streaming
     */
    async processFile(filePath) {
        console.log(`\n🎯 Processing file: ${path.basename(filePath)}`);
        
        // First pass: count records
        this.totalCount = await this.countRecords(filePath);
        
        // Second pass: process records
        return new Promise((resolve, reject) => {
            let isSchemaAnalyzed = false;
            let schemaBatch = [];
            
            const pipeline = fs.createReadStream(filePath, { encoding: 'utf8' })
                .pipe(parser())
                .pipe(new StreamArray());
            
            pipeline.on('data', async (data) => {
                const record = data.value;
                
                // Collect first batch for schema analysis
                if (!isSchemaAnalyzed) {
                    schemaBatch.push(record);
                    
                    if (schemaBatch.length >= 100) { // Analyze schema from first 100 records
                        pipeline.pause();
                        
                        this.analyzeSchema(schemaBatch);
                        await this.createTable();
                        
                        // Process the schema batch
                        await this.insertBatch(schemaBatch);
                        
                        isSchemaAnalyzed = true;
                        schemaBatch = null;
                        pipeline.resume();
                    }
                    return;
                }
                
                // Add to current batch
                this.currentBatch.push(record);
                
                // Process batch when full
                if (this.currentBatch.length >= this.batchSize) {
                    pipeline.pause();
                    await this.insertBatch(this.currentBatch);
                    this.currentBatch = [];
                    pipeline.resume();
                }
            });
            
            pipeline.on('end', async () => {
                // Process remaining records
                if (!isSchemaAnalyzed && schemaBatch.length > 0) {
                    this.analyzeSchema(schemaBatch);
                    await this.createTable();
                    await this.insertBatch(schemaBatch);
                } else if (this.currentBatch.length > 0) {
                    await this.insertBatch(this.currentBatch);
                }
                
                console.log('\n✅ Processing completed!');
                resolve();
            });
            
            pipeline.on('error', reject);
        });
    }

    /**
     * Initialize database
     */
    initDatabase(outputPath) {
        return new Promise((resolve, reject) => {
            // Ensure output directory exists
            if (!fs.existsSync(this.outputDir)) {
                fs.mkdirSync(this.outputDir, { recursive: true });
            }
            
            // Remove existing database file
            if (fs.existsSync(outputPath)) {
                fs.unlinkSync(outputPath);
                console.log('🗑️ Removed existing database file');
            }
            
            this.db = new sqlite3.Database(outputPath, (err) => {
                if (err) {
                    reject(err);
                } else {
                    console.log('💾 SQLite database initialized');
                    
                    // Optimize SQLite for bulk inserts
                    this.db.serialize(() => {
                        this.db.run('PRAGMA journal_mode = WAL');
                        this.db.run('PRAGMA synchronous = NORMAL');
                        this.db.run('PRAGMA cache_size = 10000');
                        this.db.run('PRAGMA temp_store = MEMORY');
                    });
                    
                    resolve();
                }
            });
        });
    }

    /**
     * Close database connection
     */
    closeDatabase() {
        return new Promise((resolve) => {
            if (this.insertStatement) {
                this.insertStatement.finalize();
            }
            
            if (this.db) {
                this.db.close((err) => {
                    if (err) {
                        console.error('Error closing database:', err);
                    } else {
                        console.log('💾 Database connection closed');
                    }
                    resolve();
                });
            } else {
                resolve();
            }
        });
    }

    /**
     * Main conversion process
     */
    async convert() {
        try {
            console.log('🚀 Starting JSON to SQLite conversion...\n');
            
            // Find JSON files in input directory
            const files = fs.readdirSync(this.inputDir)
                .filter(file => file.endsWith('.json'))
                .map(file => path.join(this.inputDir, file));
            
            if (files.length === 0) {
                throw new Error('No JSON files found in input directory');
            }
            
            console.log(`📁 Found ${files.length} JSON file(s):`, files.map(f => path.basename(f)).join(', '));
            
            for (const filePath of files) {
                const fileName = path.basename(filePath, '.json');
                const outputPath = path.join(this.outputDir, `${fileName}.db`);
                
                // Initialize database for this file
                await this.initDatabase(outputPath);
                
                // Process the file
                await this.processFile(filePath);
                
                // Close database
                await this.closeDatabase();
                
                const fileSize = fs.statSync(outputPath).size;
                const fileSizeMB = (fileSize / 1024 / 1024).toFixed(2);
                
                console.log(`\n🎉 Conversion completed!`);
                console.log(`📊 Total records processed: ${this.processedCount.toLocaleString()}`);
                console.log(`💾 Output database: ${outputPath}`);
                console.log(`📏 Database size: ${fileSizeMB} MB`);
                console.log(`⏱️ Total time: ${((Date.now() - this.startTime) / 1000).toFixed(2)} seconds\n`);
                
                // Reset counters for next file
                this.processedCount = 0;
                this.totalCount = 0;
                this.schema.clear();
                this.insertStatement = null;
                this.startTime = Date.now();
            }
            
        } catch (error) {
            console.error('\n❌ Error during conversion:', error.message);
            await this.closeDatabase();
            process.exit(1);
        }
    }
}

// Run the converter
if (require.main === module) {
    const converter = new JSONToSQLiteConverter();
    converter.convert();
}

module.exports = JSONToSQLiteConverter;
