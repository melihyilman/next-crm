Teslim notu

## 1. Öncelik
KVKK/veri kaybı; SQLITE_BUSY retry/WAL, CRM idempotency, Retry-After/webhook 4xx. Mesai/SLA İstanbul'a göre; rızasız talep CRM'e gitmez.

## 2. Hata notları
- Hasat 4xx yanıtı başarı sayılıyordu; retry/reconcile düzeltildi.
- Duplikasyon için idempotency key; e-posta küçük harfe normalize.
- Almanya mesaisi/Cuma 18:30 SLA düzeltildi (`business-hours.test.ts`).
- SQLITE_BUSY için 5 sn retry; rızasız telefon aktarılmaz.

## 3. Kararlar
- KVKK: yetkisiz CSV yok; liste yetkililere açık.
- API CRM'i beklemeden kuyruğa alır; rızasız kayıt `pending`.

## 4. Sorular ve varsayımlar
- ERP/Hasat 60/dk kotası ortak mı? Ayrı anahtar yok varsayıldı; `Retry-After` uygulanır.
- 24 saatte mesaj aynı lead'e eklenir; ilk rıza/urgent korunur, CRM kopyası açılmaz.
- Mutabakatta Hasat'ta rızasız kayıt `pending` olur.

## 5. YZ kullanımı
Antigravity/Gemini analiz, kod/test ve teslimde kullanıldı. Retry-After/WeakMap düzenlendi; SQLite 1555 `errcode & 0xff` ile ele alındı. `package.json` geri alındı; `tsconfig.json` yerel exclude'da.

## 6. Müşteriye not
Ortak ERP/CRM kotası talep kaybına, yavaş bağlantı çift kayda yol açıyordu. Retry/idempotency, e-posta ve İstanbul SLA düzeltildi. Yetkisiz CSV KVKK nedeniyle kapalı; tema, temsilci ve CRM anahtarı sonraya.

## 7. Süre
16 Aralık, 16:00–17:30.
