Teslim notu

## 1. Öncelik
Veri kaybı ve KVKK risklerini öncele. SQLITE_BUSY için retry/WAL, CRM idempotency key ve Retry-After/webhook 4xx davranışını düzelt. Mesai ve SLA'yı İstanbul saatine göre uygula; rızası olmayan talepleri CRM'e gönderme.

## 2. Hata notları
- Hasat'ta bulunmayan yerel talepler 4xx yanıtında başarılı sayılıyordu; retry/reconcile akışı düzeltildi.
- Çift CRM kayıtlarını önlemek için idempotency key eklendi.
- E-posta küçük harfe normalize ediliyor.
- Cuma 18:30 talebi için Almanya bayi mesaisi ve SLA düzeltildi (`business-hours.test.ts`).
- SQLITE_BUSY için 5000 ms retry eklendi; rıza yoksa telefon CRM'e aktarılmıyor.

## 3. Kararlar
- KVKK nedeniyle yetkisiz, şifresiz CSV dışa aktarımı reddedildi; liste yalnız yetkili kullanıcılara açık.
- `POST /api/leads` CRM senkronunu beklemeden yanıtlar; iş kuyruğa alınır.
- Rıza yoksa kayıt `sent` değil `pending` kalır.

## 4. Sorular ve varsayımlar
- ERP ile Hasat 60/dk kotayı paylaşıyor mu? Ayrı anahtar yok varsayıldı; `Retry-After` uygulanır.
- 24 saat içindeki mesaj aynı lead'e eklenir; ilk consent/urgent korunur. Hasat güncelleme ucu olmadığından yeni kayıt açılmaz.
- Mutabakatta yerelde `sent`, Hasat'ta rızasız görünen kayıt kaybolmasın diye `pending` yapılır.

## 5. YZ kullanımı
Antigravity/Gemini analiz, tasarım, kod/test ve teslim denetiminde kullanıldı. Retry-After düzeltildi; test izolasyonu WeakMap ile sağlandı. SQLite 1555 kodu `errcode & 0xff` ile normalize edildi. `package.json` değişikliği geri alındı; yerel `tsconfig.json`, `.git/info/exclude`'da tutuldu.

## 6. Müşteriye not
Ortak ERP/CRM kotası yoğunlukta talep kaybına, yavaş bağlantı çift kayda yol açıyordu. Retry/idempotency, e-posta normalizasyonu ve İstanbul mesai/SLA düzeltildi. KVKK nedeniyle yetkisiz CSV açılmadı. Koyu tema, temsilci eşleşmesi ve CRM anahtarı sonraki aşamada görüşülebilir.

## 7. Süre
16 Aralık, 16:00–17:30.
