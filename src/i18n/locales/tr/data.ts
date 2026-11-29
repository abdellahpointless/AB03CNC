import type { Translation } from '../../types';
import type en from '../en/data';

/* Türkçe metinler: data. */
const data: Translation<typeof en> = {
  lessons: {
    title: 'Takım yolu öğrenme kayıtları',
    description:
      'Takım yolunda bir program 3B modeliyle her kontrol edildiğinde uygulama modeli, programı, farkları ve her operasyonun nasıl işlendiğini saklar; dönüş aramasından sonra ayrıca M0 açıklamalarının ne dediğini ve parçayı doğru yapan dönüşleri. Uygulamayı ve dönüşlerin okunmasını geliştirmek için bir dönemin kayıtlarını indirip dosyayı gönderin.',
    from: 'Başlangıç',
    to: 'Bitiş',
    progress: '{{count}} kayıt okundu…',
    download: 'Öğrenme kayıtlarını indir',
    none: 'Henüz öğrenme kaydı yok.',
    done: '{{count}} öğrenme kaydı indirildi.',
    turnsImport: 'Öğrenilmiş dönüşleri içe aktar',
    turnsHelp: 'Programlar ve 3B modellerinden oluşturulan bir learned-turns.json: bundan sonra tüm ülkeler bu bağlamaları doğru okur.',
    turnsBad: 'Bu bir öğrenilmiş dönüşler dosyası değil.',
    turnsDone: '{{count}} öğrenilmiş dönüş tüm ülkeler için içe aktarıldı.',
  },
  backup: {
    title: 'Yedekleme ve geri yükleme',
    descBefore: 'Hesapları (şifreler hariç), takım listesini, takım veritabanını, program geçmişini, parça kayıtlarını, tezgahları, önleyici bakımı ve paralelleri tek bir JSON dosyası olarak indirin veya bir yedeği geri yükleyin: geri yükleme yalnızca eksik olanı ekler; tezgahlar, önleyici bakım ve paraleller ise yalnızca aynı ülkenin yeni bir kurulumuna yüklenir. Eski sürüm dosyaları (',
    descAfter: ') da içe aktarılabilir; böylece arşivlenmiş geçmiş geri gelir.',
    download: 'Yedeği indir',
    includePrograms: 'G-kodu dosyalarını dahil et (dosya büyür)',
    restore: 'Yedek dosyasını geri yükle / içe aktar...',
    replaceTools: 'Takım listesini dosyadakiyle değiştir',
    reading: '{{name}} okunuyor ({{size}} KB)...',
    invalidJson: 'Bu dosya geçerli bir JSON dosyası değil.',
  },
  retention: {
    title: 'Geçmiş temizliği (isteğe bağlı)',
    description:
      'Geçmiş, 30 günden sonra artık operatörleri engellemiyor. Ücretsiz veritabanı yıllarca kayıt tutabilir; bu yüzden temizlik yalnızca isterseniz gereklidir.',
    olderThan: 'Şundan eski kayıtları sil:',
    days: 'gün',
    archiveDelete: 'Arşivle ve sil',
    clearAll: 'Tüm geçmişi temizle',
    done: 'Tamamlandı',
    confirmPrune:
      '{{days}} günden eski geçmiş kayıtları (ve kayıtlı G-kodu dosyaları) silinsin mi?\n\nSilinen kayıtların JSON arşivi önce indirilir.',
    confirmClearAll:
      'TÜM geçmiş kayıtları ve kayıtlı G-kodu dosyaları silinsin mi?\n\nÖnce tam bir JSON arşivi indirilir. "Kazanılan süre" sayacı sıfırlanmaz.',
    typeToConfirm: 'Onaylamak için {{word}} yazın',
    deleteWord: 'SİL',
    noneOlder: '{{days}} günden eski kayıt yok.',
    removed_one: 'Arşiv indirildi, {{count}} kayıt silindi.',
    removed_other: 'Arşiv indirildi, {{count}} kayıt silindi.',
  },
  log: {
    createdAccounts: 'Oluşturulan hesaplar: {{names}}',
    keptAccounts: 'Zaten mevcut, olduğu gibi bırakıldı: {{names}}',
    historyProgress: 'Geçmiş: {{done}}/{{total}} işlendi',
    partsImported: 'Parça kayıtları: {{total}} kayıttan {{inserted}} tanesi yeni',
    partsUnknown_one: '{{count}} parça kaydı alınmadı: burada {{names}} adlı bir hesap yok. O hesabı açın, sonra yeniden geri yükleyin.',
    partsUnknown_other: '{{count}} parça kaydı alınmadı: burada {{names}} adlı hesaplar yok. O hesapları açın, sonra yeniden geri yükleyin.',
    downloadingShop: 'Tezgahlar, önleyici bakım ve paraleller indiriliyor...',
    shopImported: 'Tezgahlar, önleyici bakım ve paraleller: {{total}} kayıttan {{inserted}} tanesi geri yüklendi',
    downloadingTools: 'Takım listesi indiriliyor...',
    downloadingAccounts: 'Hesaplar indiriliyor...',
    downloadingHistory: 'Geçmiş indiriliyor...',
    historyCount: 'Geçmiş: {{count}} kayıt...',
    downloadingParts: 'Parça kayıtları indiriliyor...',
    programsCount: 'Programlar: {{done}}/{{total}}...',
    backupReady: 'Yedek hazır.',
    toolsReplaced: 'Takım listesi değiştirildi: {{count}} takım.',
    toolsSkipped:
      'Dosyadaki takım listesi atlandı (geri yüklemek için "Takım listesini dosyadakiyle değiştir" seçeneğini işaretleyin).',
    importingHistory_one: '{{count}} geçmiş kaydı içe aktarılıyor...',
    importingHistory_other: '{{count}} geçmiş kaydı içe aktarılıyor...',
    historyRestored_one: 'Geçmiş: {{count}} yeni kayıt eklendi, {{present}} kayıt zaten mevcuttu.',
    historyRestored_other: 'Geçmiş: {{count}} yeni kayıt eklendi, {{present}} kayıt zaten mevcuttu.',
    restoreFinished: 'Geri yükleme tamamlandı.',
  },
  errors: {
    notBackup: 'Bu dosya bir CNC Process Pro yedeği değil',
    emptyBackup: 'Bu dosyada geçmiş, takım veya parça kaydı bulunamadı',
  },
};
export default data;
