# JSON to SQLite Converter

Bu proje, büyük MongoDB JSON dosyalarını SQLite veritabanı dosyalarına dönüştürmek için optimize edilmiş bir Node.js scriptidir. 23GB gibi büyük dosyalar için tasarlanmış olup, bellek kullanımını minimum seviyede tutar ve streaming teknolojisi kullanır.

## Özellikler

- ✅ **Streaming İşleme**: Büyük dosyaları belleğe almadan parça parça işler
- ✅ **Progress Gösterimi**: Terminal'de gerçek zamanlı ilerleme bilgisi
- ✅ **MongoDB Format Desteği**: `$numberLong`, `$oid` gibi MongoDB formatlarını otomatik çözümler
- ✅ **Otomatik Schema Analizi**: İlk 100 kayıttan otomatik tablo yapısı oluşturur
- ✅ **Batch İşleme**: 1000'li gruplar halinde veritabanına yazar (performans için)
- ✅ **Kolon Adı Düzenleme**: `username.value` -> `username` gibi dönüşümler
- ✅ **_id Filtreleme**: MongoDB'nin `_id` alanını otomatik görmezden gelir

## Kurulum

```bash
npm install
```

## Kullanım

1. JSON dosyanızı `input/` klasörüne koyun
2. Scripti çalıştırın:

```bash
npm start
# veya
node script.js
```

3. Çıktı `output/` klasöründe `.db` uzantılı dosya olarak oluşacak

## Proje Yapısı

```
jsontodb/
├── input/          # JSON dosyalarının konulacağı klasör
├── output/         # SQLite dosyalarının oluşturulacağı klasör
├── script.js       # Ana conversion scripti
├── package.json    # Node.js dependencies
└── README.md       # Bu dosya
```

## JSON Format Desteği

Script aşağıdaki MongoDB formatlarını destekler:

```json
{
  "_id": {
    "$oid": "65e4c3cd1fb5e4142ddfc46d"
  },
  "UserID": {
    "$numberLong": "123123"
  },
  "Username": "John Doe",
  "City": "London",
  "AboutMe": "Hey there, I'm John!"
}
```

## Performans Optimizasyonları

- **WAL Mode**: SQLite WAL (Write-Ahead Logging) modu aktif
- **Batch Inserts**: 1000'li gruplar halinde transaction'lar
- **Memory Cache**: 10000 sayfa cache boyutu
- **Streaming**: Dosya belleğe alınmaz, parça parça işlenir

## Progress Çıktısı

```
🚀 Processing: [100000/80000000] (1.3%) | Rate: 15000 rec/sec | ETA: 5333s
```

- İlk sayı: İşlenen kayıt sayısı
- İkinci sayı: Toplam kayıt sayısı
- Yüzde: Tamamlanma oranı
- Rate: Saniyede işlenen kayıt sayısı
- ETA: Tahmini kalan süre (saniye)

## Sistem Gereksinimleri

- Node.js 14.0.0 veya üzeri
- Yeterli disk alanı (JSON dosyası boyutunun yaklaşık %30'u kadar)
- RAM: Minimum 512MB (büyük dosyalar için daha fazla önerilir)

## Örnek Kullanım

Bir MongoDB export dosyası için:

```bash
# JSON dosyasını input klasörüne koy
cp large_export.json input/

# Scripti çalıştır
node script.js

# Çıktı dosyası output/large_export.db olarak oluşur
```

## Hata Ayıklama

Eğer script hata verirse:

1. JSON dosyasının geçerli bir array formatında olduğundan emin olun
2. Disk alanının yeterli olduğunu kontrol edin
3. Node.js versiyonunun 14.0.0+ olduğunu doğrulayın

## Lisans

Bu proje MIT lisansı altında lisanslanmıştır.

