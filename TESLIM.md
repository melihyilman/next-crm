Teslim notu

<!-- Yedi bölümün başlıklarını değiştirmeyin; npm run teslim sözcük sınırlarını denetler. Bu yorumlar sayılmaz. -->

## 1. Öncelik
Sırasıyla;

Veri kaybını önlemek, kvkk, SQLITE_BUSY için retry + idempotancy key +Wal. retry-after de 4xx dönmesi webhookda sent ama 4xx alması

Mesai ve SLA(istanbul utc+3) yapılması
kvkk yoksa veri ihlali nedeniyle reddedildi
<!-- En çok 200 sözcük. İlk 15 dakikada yazıp commit edin, sonda güncelleyin: neyi hangi sırayla yapacaksınız, neyi yapmayacaksınız, neden. -->

## 2. Hata notları
yerelde olup hasatta olmayanlar için kayıtlarda 4xx başarılı sayılıyor retry-client düzenlendi
çift crm kaydı için idempotancy eklendi
eposta küçük harfe çevriliyo?
SLA Cuma 18:30 talebine 20:30; almanya bayisi için mesai business-hours.test.ts
SQLITE_BUSY için 5000ms retry eklendi
kvkk da numara kaldırıldı

<!-- En çok 400 sözcük. Her arıza için: belirti, hipotez, kanıt, düzeltme, regresyon testi. -->

## 3. Kararlar
şifresiz açık csv reddedildi kvkk dan dolayı liste herkese açık yetkili kişiler görmeli
POST /api/leads yanıtı bekletmiyor kuyruğa atılıyo
kvkk yoksa kaydı sent yerine pending yapılıyo

<!-- 3–5 karar, en çok 300 sözcük. Her biri için: seçtiğiniz, reddettiğiniz seçenek, neden, hangi koşulda fikriniz değişir. -->

## 4. Sorular ve varsayımlar
Saat 10:00 ERP aktarımı aynı Hasat anahtarını (60/dk) paylaşıyor; ayrı anahtar verilebilir mi? Paylaşımlı kota varsayılarak `Retry-After` soğuması
24 saat içindeki ek mesajın messages a eklendiği, ilk consent/urgent seçimini ezmediği ve Hasat güncelleme endpointi olmadığından yeni kayıt açılmadığı varsayıldı
mutabakatta yerelde sent olup hasatta kvkk olmayan taleplerin pazartesi kaybolduğu varsayılarak pending yaptım
<!-- En çok 150 sözcük. Müşteriye soracağınız sorular ve onların yerine kullandığınız varsayımlar. -->

## 5. YZ kullanımı
Kod/`ornek.log` analizi, tasarım, kod/test yazımı ve teslim sınırı denetiminde yapay zekâ asistanı (Antigravity / Gemini) kullanıldı.
retry-after durumunu crmurl ile değiştirdi
test sızıntıları için WeakMap değiştirildi
Testte Node SQLite sürücüsünün genişletilmiş kod (1555) döndürdüğü yakalanarak db.ts e errcode & 0xff eklendi. package.json değişikliği geri alınıp yerel `tsconfig.json` .git/info/exclude'a taşındı.
commit içeriği hazırlandı
<!-- En çok 250 sözcük. Hangi aracı neyde kullandınız, neyi değiştirdiniz ya da reddettiniz, nasıl doğruladınız. -->

## 6. Müşteriye not
Pazartesi den beri yaşanan sorunu çözdük. Sabah 10:00 yoğunluğunda ERP aktarımınızla aynı CRM hız sınırına takılan taleplerin kaybolmasını, yavaş bağlantıda çift kayıt açılmasını ve harf farkından doğan mükerrer talepleri giderdik.
Yanıt sürelerini ve bot kapanış sürelerini istanbul saatine göre ayarladık.
talepler anlık düşüyor, yeni filtreler ekledik erkana
csv dosyası açık şifresiz olduğu için kvkk gereği açmadık.
koyu temayı, temsilci telefon/bölge eşleşmesini ve crm api key ini sonraki aşamada görüşebiliriz.

<!-- En çok 150 sözcük. Selin Arıkan'a, teknik olmayan dille: ne oldu, ne düzeldi, ne bekliyor. -->

## 7. Süre
16aralık 16:00- 17:30
<!-- Puanlanmaz. Bölüm bölüm yaklaşık kaç dakika harcadınız. -->
