import { registerTurkish } from './i18n';

/*
 * Turkish versions of the server's messages (sent to the Türkiye instance only).
 * - Exact messages: the English text exactly as thrown.
 * - Patterns: messages that contain a number, a name or a field name. Values are kept unchanged.
 * Anything not listed here is sent in English.
 */

/** Field names passed to str() / num() / optStr() / optNum() / intParam(). Unknown names stay in English. */
const FIELD: Record<string, string> = {
  // auth
  Username: 'Kullanıcı adı',
  Password: 'Şifre',
  'Current password': 'Mevcut şifre',
  Challenge: 'Doğrulama oturumu',
  Code: 'Kod',
  // master hub (Telegram invitations)
  Name: 'Ad',
  // history
  id: 'Kayıt kimliği',
  machine: 'Tezgah',
  size: 'Dosya boyutu',
  olderThanDays: 'Gün sayısı',
  limit: 'Kayıt sınırı',
  offset: 'Başlangıç konumu',
  after: 'Başlangıç kaydı',
  page: 'Sayfa',
  // machines / preventive maintenance
  Note: 'Not',
  'Problem description': 'Arıza açıklaması',
  Title: 'Başlık',
  // fleet
  'Machine name': 'Tezgah adı',
  Model: 'Model',
  Pockets: 'Cep sayısı',
  Sort: 'Sıra',
  'Max rpm': 'Azami devir',
  'Max feed': 'Azami ilerleme',
  Rapid: 'Hızlı hareket',
  'Tool change': 'Takım değiştirme süresi',
  // analytics
  seconds: 'Kazanılan süre (saniye)',
  // tools
  'Tool id': 'Takım kimliği',
  Category: 'Kategori',
  Pocket: 'Cep numarası',
  'Tool number': 'Takım numarası',
  Diameter: 'Çap',
  Length: 'Uzunluk',
  // parts
  'SAP number': 'SAP numarası',
  // alerts (safety override)
  Machine: 'Tezgah',
  Program: 'Program',
  // toolpath learning records and lessons export
  fileName: 'Dosya adı',
  start: 'Başlangıç benzerliği',
  match: 'Eşleşme oranı',
  key: 'Kayıt anahtarı',
  rel: 'Dönüş',
  n: 'Adet',
  from: 'Başlangıç tarihi',
  to: 'Bitiş tarihi',
};

const field = (name: string): string => FIELD[name] ?? name;

registerTurkish(
  {
    // ---- index.ts (routing, access, unexpected errors) ----
    'Missing client header': 'İstemci başlığı eksik.',
    'Cross-site request refused': 'Siteler arası istek reddedildi.',
    'This country is not available yet.': 'Bu ülke henüz kullanılamıyor.',
    'Not signed in': 'Oturumunuz açık değil. Lütfen giriş yapın.',
    'Admin access required': 'Bu işlem için yönetici yetkisi gerekiyor.',
    'Invalid URL': 'Geçersiz adres (URL).',
    'Method not allowed': 'Bu istek yöntemine izin verilmiyor.',
    'Not found': 'Bulunamadı.',
    'The free Cloudflare database quota for today is used up. It resets at midnight UTC.':
      'Bugünkü ücretsiz Cloudflare veritabanı kotası doldu. Kota gece yarısı (UTC) sıfırlanır.',
    'Server error. Please try again.': 'Sunucu hatası. Lütfen tekrar deneyin.',

    // ---- http.ts (request body) ----
    'Content-Type must be application/json': 'Content-Type başlığı application/json olmalıdır.',
    'Request body too large': 'İstek çok büyük.',
    'Invalid JSON body': 'İstek içeriği geçerli bir JSON değil.',
    'Empty body': 'İstek içeriği boş.',
    'A part and a text are needed.': 'Bir parça ve bir metin gerekli.',
    'Only its author adds files, while it is open.': 'Dosyaları yalnızca bildirimi yazan, bildirim açıkken ekler.',
    'That file is there already.': 'Bu dosya zaten var.',
    'Empty file': 'Dosya boş.',
    'Not an image': 'Bu bir resim değil.',
    'The reports’ storage is full: mark some reports done first.': 'Bildirimlerin deposu dolu: önce bazı bildirimleri bitti olarak işaretleyin.',
    'The file is incomplete.': 'Dosya eksik.',

    // ---- security.ts (password policy, quotas) ----
    'This password is too common. Choose something harder to guess.':
      'Bu şifre çok yaygın. Lütfen tahmin edilmesi daha zor bir şifre seçin.',
    'The password must not contain the username.': 'Şifre, kullanıcı adını içermemelidir.',
    'Daily upload limit reached. Try again tomorrow.': 'Günlük yükleme sınırına ulaşıldı. Lütfen yarın tekrar deneyin.',
    'Too many searches. Wait a few minutes.': 'Çok fazla arama yapıldı. Lütfen birkaç dakika bekleyin.',

    // ---- auth.ts ----
    'Username can only contain letters, numbers, dots, dashes, underscores and @':
      'Kullanıcı adı yalnızca harf, rakam, nokta, tire, alt çizgi ve @ içerebilir.',
    'Current password is incorrect': 'Mevcut şifre yanlış.',
    'Invalid username or password': 'Kullanıcı adı veya şifre hatalı.',
    'Sign-in expired. Please enter your password again.': 'Giriş süresi doldu. Lütfen şifrenizi yeniden girin.',
    'Wrong code. Check the time on your phone and try again.':
      'Kod yanlış. Telefonunuzdaki saati kontrol edip tekrar deneyin.',
    'The first admin of this country is created by the master admin.':
      'Bu ülkenin ilk yönetici hesabı henüz oluşturulmadı.',
    'Setup has already been completed. Please sign in.': 'Kurulum zaten tamamlandı. Lütfen giriş yapın.',
    'The new password must be different from the current one.': 'Yeni şifre mevcut şifreden farklı olmalıdır.',
    'Two-step sign-in is already on.': 'İki adımlı doğrulama zaten açık.',
    'Start the setup again.': 'Lütfen kurulumu yeniden başlatın.',
    'The setup changed in another window. Start again.':
      'Kurulum başka bir pencerede değiştirildi. Lütfen yeniden başlayın.',
    'Two-step sign-in is not on.': 'İki adımlı doğrulama açık değil.',
    'Wrong code.': 'Kod yanlış.',
    'This username is reserved. Choose another one.':
      'Bu kullanıcı adı ayrılmış. Lütfen başka bir kullanıcı adı seçin.',

    // ---- routes/users.ts ----
    'Role must be ADMIN or MACHINIST': 'Rol ADMIN (yönetici) veya MACHINIST (operatör) olmalıdır.',
    'User already exists': 'Bu kullanıcı zaten mevcut.',
    'User not found': 'Kullanıcı bulunamadı.',
    'You cannot change your own role': 'Kendi rolünüzü değiştiremezsiniz.',
    'Change your own password from the Security menu': 'Kendi şifrenizi Güvenlik menüsünden değiştirin.',
    'Turn off your own two-step sign-in from the Security menu':
      'Kendi iki adımlı doğrulamanızı Güvenlik menüsünden kapatın.',
    'Nothing to update': 'Güncellenecek bir değişiklik yok.',
    'At least one admin account must remain': 'En az bir yönetici hesabı kalmalıdır.',
    'You cannot delete your own account': 'Kendi hesabınızı silemezsiniz.',

    // ---- routes/master.ts (master hub: in Turkish when its dashboard is in Turkish) ----
    'This country is not connected yet.': 'Bu ülke henüz bağlanmadı.',
    'Unknown country': 'Bilinmeyen ülke.',
    'This username is already used by a master account.':
      'Bu kullanıcı adı bir ana yönetici hesabı tarafından kullanılıyor.',
    'A master account already exists. Ask a master admin to add more.':
      'Zaten bir ana yönetici hesabı var. Yeni hesap eklemek için bir ana yöneticiye başvurun.',
    'This country could not be read right now.': 'Bu ülkenin verileri şu anda okunamıyor.',
    'At least one master account must remain': 'En az bir ana yönetici hesabı kalmalıdır.',
    'Invalid value': 'Geçersiz değer.',
    'Invalid program': 'Geçersiz program.',

    // ---- routes/alerts.ts, alerts.ts (Telegram alerts, master dashboard) ----
    'Telegram is not set up yet': 'Telegram henüz kurulmadı.',
    'Telegram is not set up': 'Telegram kurulmadı.',
    'Telegram could not be reached. Check the bot token.': "Telegram'a ulaşılamadı. Bot anahtarını (token) kontrol edin.",
    'Telegram could not be reached': "Telegram'a ulaşılamadı.",
    'Invalid person': 'Geçersiz kişi.',
    'This link belongs to another account': 'Bu bağlantı başka bir hesaba ait.',
    'This link has expired. Create a new one.': 'Bu bağlantının süresi doldu. Yeni bir bağlantı oluşturun.',
    'Telegram is not linked': 'Telegram bağlı değil.',
    'Invalid Telegram username': 'Geçersiz Telegram kullanıcı adı.',
    'Add your Telegram username first': 'Önce Telegram kullanıcı adınızı ekleyin.',

    // ---- routes/admin.ts (backup restore / import) ----
    'users must be an array (max 3 per request)': 'Kullanıcılar bir liste olarak gönderilmelidir (istek başına en fazla 3).',
    'toolbox object required': 'Takım listesi verisi eksik.',
    "mode must be 'update' or 'replace'": "İçe aktarma modu 'update' (güncelle) veya 'replace' (değiştir) olmalıdır.",
    'machines object required': 'Tezgah verisi eksik.',
    'Between 1 and 20 machines per import': 'Her içe aktarmada 1 ile 20 arasında tezgah olmalıdır.',
    'records must be an array (max 200)': 'Kayıtlar bir liste olarak gönderilmelidir (en fazla 200).',
    'id and code are required': 'Kayıt kimliği ve program kodu zorunludur.',
    'entries must be an array (max 300)': 'Parça kayıtları bir liste olarak gönderilmelidir (en fazla 300).',

    // ---- routes/history.ts ----
    'record required': 'Kayıt verisi eksik.',
    'Unsupported code encoding': 'Program dosyasının kodlaması desteklenmiyor.',
    'Program file is too large to store': 'Program dosyası kaydedilemeyecek kadar büyük.',
    'The G-code file for this record is not stored on the server.':
      'Bu kayda ait G-kodu dosyası sunucuda kayıtlı değil.',
    'Stored program file is incomplete.': 'Sunucudaki program dosyası tam değil.',

    // ---- routes/machines.ts (preventive maintenance) ----
    'Frequency must be SHIFT_START, SHIFT_END, DAILY, WEEKLY, MONTHLY or QUARTERLY':
      'Sıklık SHIFT_START (vardiya başı), SHIFT_END (vardiya sonu), DAILY (günlük), WEEKLY (haftalık), MONTHLY (aylık) veya QUARTERLY (üç aylık) olmalıdır.',
    'Only start and end of shift tasks can be reported for the previous shift': 'Önceki vardiya için yalnızca vardiya başı ve sonu görevleri bildirilebilir.',
    'Nobody worked on this machine in the previous shift': 'Önceki vardiyada bu tezgahta kimse çalışmadı.',
    'Nobody else worked on this machine in the previous shift': 'Önceki vardiyada bu tezgahta başka kimse çalışmadı.',
    'This task did not exist in the previous shift': 'Bu görev önceki vardiyada yoktu.',
    'This task was already reported for the previous shift': 'Bu görev önceki vardiya için zaten bildirildi.',
    'Check not found': 'Kontrol maddesi bulunamadı.',
    'The vise is already reported damaged': 'Mengene zaten hasarlı olarak bildirildi.',
    'Give the new admin a new password of at least 10 characters': 'Yeni yöneticiye en az 10 karakterli yeni bir şifre verin.',
    'Only checklist items can be marked as done': 'Yalnızca kontrol listesi maddeleri yapıldı olarak işaretlenebilir.',
    'An end of shift task is done in the last 45 minutes of the shift': 'Vardiya sonu görevi vardiyanın son 45 dakikasında yapılır.',
    'Action must be DONE, PROBLEM or RESOLVE': 'İşlem DONE, PROBLEM veya RESOLVE olmalıdır.',
    'Action must be DONE, PROBLEM, STOPS or RESOLVE': 'İşlem DONE, PROBLEM, STOPS veya RESOLVE olmalıdır.',
    'stops must be true or false': 'stops true veya false olmalıdır.',
    'Only an open problem can stop the machine': 'Yalnızca açık bir arıza tezgahı durdurabilir.',
    'This check has an open problem: mark it fixed first': 'Bu kontrolde açık bir arıza var: önce giderildi olarak işaretleyin.',
    'There is no open problem to mark fixed': 'Giderildi olarak işaretlenecek açık bir arıza yok.',
    'Only checklist items can be edited': 'Yalnızca kontrol listesi maddeleri düzenlenebilir.',
    'userIds must be a list of user ids': 'Kullanıcı kimlikleri bir liste olarak gönderilmelidir.',
    'Unknown user in the list': 'Listede bilinmeyen bir kullanıcı var.',

    // ---- routes/fleet.ts ----
    'Unknown machine': 'Bilinmeyen tezgah.',
    'Unknown machine photo': 'Bilinmeyen tezgah fotoğrafı.',
    'The machine name needs at least one letter or digit': 'Tezgah adında en az bir harf veya rakam bulunmalıdır.',

    // ---- routes/cales.ts ----
    'Unknown cale height': 'Bilinmeyen paralel ölçüsü.',
    'This pair is not reported missing': 'Bu çift kayıp olarak bildirilmemiş.',
    'kind must be MISSING, DAMAGED or FOUND': 'Tür MISSING (kayıp), DAMAGED (hasarlı) veya FOUND (bulundu) olmalıdır.',
    'count must be 1 or 2': 'Adet 1 veya 2 olmalıdır.',
    'New cales are already requested for this pair, or it is in its place': 'Bu çift için yeni paralel zaten istendi veya çift yerinde.',
    'Stock must be a whole number from 0 to 9999': 'Stok 0 ile 9999 arasında bir tam sayı olmalıdır.',
    'decision must be APPROVE or REJECT': 'Karar APPROVE (onayla) veya REJECT (reddet) olmalıdır.',
    'This request was already decided': 'Bu talep zaten karara bağlandı.',
    'Out of stock': 'Stokta yok.',
    'This pair is back in its place, or the request was already decided': 'Bu çift yerine döndü veya talep zaten karara bağlandı.',
    'Choose a valid period': 'Geçerli bir dönem seçin.',

    // ---- routes/tools.ts ----
    'Tool body required': 'Takım verisi eksik.',
    'tools must be a non-empty array (max 100)': 'Takım listesi boş olamaz (en fazla 100 takım).',

    // ---- routes/parts.ts ----
    'SAP number can only contain letters, numbers, hyphens (-), underscores (_), and periods (.).':
      'SAP numarası yalnızca harf, rakam, tire (-), alt çizgi (_) ve nokta (.) içerebilir.',
    'Quantity must be between 1 and 9999.': 'Adet 1 ile 9999 arasında olmalıdır.',
    'Kind must be PRODUCED or MODIFICATION': 'Tür PRODUCED (üretim) veya MODIFICATION (modifikasyon) olmalıdır.',
    'Invalid month': 'Geçersiz ay.',
    'Invalid date range': 'Geçersiz tarih aralığı.',
    'A period can be at most 13 months': 'Bir dönem en fazla 13 ay olabilir.',
    'status must be APPROVED or REJECTED': 'Durum APPROVED (onaylandı) veya REJECTED (reddedildi) olmalıdır.',
    'ids must be a list of entry ids (max 200)': 'Kayıt kimlikleri bir liste olarak gönderilmelidir (en fazla 200).',
    'Month filter must look like YYYY-MM': 'Ay filtresi YYYY-AA biçiminde olmalıdır (ör. 2026-10).',

    // ---- routes/users.ts, analytics.ts, cales.ts ----
    'toolpathBeta must be true or false, on its own': 'toolpathBeta tek başına ve true veya false olarak gönderilmelidir.',
    'Invalid list of users': 'Geçersiz kullanıcı listesi.',

    // ---- routes/admin.ts (restoring the shop's records) ----
    'Unknown table': 'Bilinmeyen tablo.',
    'rows must be an array (max 300)': 'rows bir dizi olmalıdır (en fazla 300).',
    'This backup was made in another country: its machines and cales were not restored here.':
      'Bu yedek başka bir ülkede alınmış: tezgahları ve paralelleri burada geri yüklenmedi.',
    "This installation already has its own machine and cales records: the backup's were not restored, to keep them as they are.":
      'Bu kurulumun kendi tezgah ve paralel kayıtları zaten var: onları olduğu gibi korumak için yedektekiler geri yüklenmedi.',

    // ---- routes/catalog.ts, tools.ts (the tool database) ----
    'The tool database has an entry that is not valid': 'Takım veritabanında geçerli olmayan bir kayıt var.',
    'The tool database is empty': 'Takım veritabanı boş.',
    'Pick the tool from the tool database': 'Takımı takım veritabanından seçin.',
    'That tool is not in the tool database': 'Bu takım takım veritabanında yok.',
    'present must be 0, 1 or 2': 'present 0, 1 veya 2 olmalıdır.',

    // ---- routes/lessons.ts, lab.ts (toolpath learning records, tool data) ----
    'The toolpath is not switched on for you.': 'Takım yolu sizin için açık değil.',
    'kind must be turns or part': "kind 'turns' veya 'part' olmalıdır.",
    'data must be an object': 'data bir nesne olmalıdır.',
    'The record is too big.': 'Kayıt çok büyük.',
    'Daily limit of learning records reached.': 'Günlük öğrenme kaydı sınırına ulaşıldı.',
    'entries must be a list': 'Kayıtlar bir liste olarak gönderilmelidir.',
    'rel must be a turn': 'rel bir dönüş olmalıdır.',
    'Invalid tool': 'Geçersiz takım.',
    'The tool database is full.': 'Takım veritabanı dolu.',
  },
  [
    // ---- security.ts: password length ----
    [/^Password must be at least (\d+) characters for an admin account\.$/, (min) => `Yönetici hesabı için şifre en az ${min} karakter olmalıdır.`],
    [/^Password must be at least (\d+) characters\.$/, (min) => `Şifre en az ${min} karakter olmalıdır.`],

    // ---- auth.ts: lock after failed sign-ins ----
    [/^Too many failed attempts\. Try again in (\d+) minutes?\.$/, (n) => `Çok fazla başarısız deneme yapıldı. Lütfen ${n} dakika sonra tekrar deneyin.`],

    // ---- routes/master.ts ----
    [/^This username is already used in (.+)\. Choose another one\.$/, (country) => `Bu kullanıcı adı zaten kullanılıyor (ülke: ${country}). Lütfen başka bir kullanıcı adı seçin.`],

    // ---- routes/admin.ts (imports, prefixed with the machine) ----
    [/^(.+?): at most (\d+) tools per machine$/, (m, n) => `${m}: bir tezgahta en fazla ${n} takım olabilir.`],
    [/^(.+?): a machine can hold at most (\d+) tools$/, (m, n) => `${m}: bir tezgahta en fazla ${n} takım olabilir.`],
    [/^(.+?): no tools$/, (m) => `${m}: hiç takım yok.`],
    [/^(.+?): T(\d+) appears twice \(entry (\d+)\)$/, (m, t, i) => `${m}: T${t} iki kez geçiyor (${i}. kayıt).`],

    // ---- routes/machines.ts ----
    [/^(.+) is locked for you: you are responsible for other machines\.$/, (m) => `${m} tezgahı sizin için kilitli: siz başka tezgahlardan sorumlusunuz.`],

    // ---- routes/fleet.ts ----
    [/^Brand must be one of: (.+)$/, (list) => `Marka şunlardan biri olmalıdır: ${list}`],
    [/^A machine called "(.*)" already exists$/, (name) => `"${name}" adlı bir tezgah zaten var.`],

    // ---- routes/tools.ts ----
    [/^A machine can hold at most (\d+) tools$/, (n) => `Bir tezgahta en fazla ${n} takım olabilir.`],
    [/^Unknown category "(.*)"$/, (c) => `Bilinmeyen kategori: "${c}".`],
    [/^T-number (.+) is already used by another tool!$/, (n) => `T numarası ${n} zaten başka bir takımda kullanılıyor!`],
    [/^Slot (\d+) is past the last slot of this machine \((\d+)\)$/, (n, max) => `${n}. cep bu tezgahın son cebinden (${max}) sonra geliyor.`],
    [/^Slot (\d+) already holds T(\d+)$/, (n, t) => `${n}. cepte zaten T${t} var.`],
    [/^(.+?): Slot (\d+) already holds T(\d+)$/, (m, n, t) => `${m}: ${n}. cepte zaten T${t} var.`],

    // ---- http.ts: generic validators (keep these last) ----
    [/^(.+) must be a string$/, (f) => `${field(f)} metin olmalıdır.`],
    [/^(.+) is required$/, (f) => `${field(f)} zorunludur.`],
    [/^(.+) is too long \(max (\d+)\)$/, (f, max) => `${field(f)} çok uzun (en fazla ${max} karakter).`],
    [/^(.+) must be a number$/, (f) => `${field(f)} bir sayı olmalıdır.`],
    [/^(.+) must be a whole number$/, (f) => `${field(f)} tam sayı olmalıdır.`],
    [/^(.+) must be between (\S+) and (\S+)$/, (f, min, max) => `${field(f)} ${min} ile ${max} arasında olmalıdır.`],
    [/^(.+) must be an integer$/, (f) => `${field(f)} tam sayı olmalıdır.`],
  ],
);
