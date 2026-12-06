# Kimde Kaldı?

Ödünç verdiğin ve aldığın eşyaların iade günlerini takip et. Bir kayıt için eşya, kişi, ödünç tarihi ve iade günü seç. İadeyi işaretlediğinde kayıt geçmişe geçer. Yanlışlıkla kapattığın kaydı yeniden açabilirsin. İade gününü belirlemek için ödünç tarihine bir hafta, iki hafta veya 30 gün ekleyebilirsin.

Listeyi tarihe ve kayıt türüne göre filtreleyebilirsin. Arşivlemeden hemen sonra **Geri al** düğmesi görünür.

## Web

Node.js 20 veya üstüyle `npm run dev` çalıştır ve [yerel uygulamayı](http://127.0.0.1:4181/) aç. Kurulum gerektiren JavaScript bağımlılığı yoktur. Statik yayın için `index.html`, `styles.css`, `app.js`, `config.js`, `dates.js`, `records.js` ve `assets/` yeterlidir.

## Android

Android 8.0 veya üstü. APK internetsiz çalışır. **Bildirimleri aç** ile Android bildirim iznini ver. Uygulama, iade günü yerel saatle 09.00 civarında hatırlatır. Bildirimden bir saat veya ertesi gün 09.00’a erteleyebilirsin. Android pil yönetimi bildirimi geciktirebilir.

Tarayıcı ve APK kayıtları cihazda saklar. **Yedek** menüsünden JSON dosyası oluşturup aynı uygulamanın web veya Android sürümüne aktarabilirsin. İçe aktarma yeni kayıtları ekler ve aynı kimlikli mevcut kayıtları korur. Tarayıcı sürümü arka planda sistem bildirimi göndermez.

### Derleme ve test

- Web testi: `npm test`
- Android: JDK 17+, Android SDK Platform 36 ve `ANDROID_HOME` gerekir. Android Studio’da `android/` klasörünü aç veya bu klasörde Windows’ta `gradlew.bat :app:assembleDebug` çalıştır.
- Otomatik Android akış testi için ayrıca `:app:assembleDebugAndroidTest` derle. İki APK’yı emülatöre kur ve Android 13 ve üstünde `adb shell pm grant app.kimdekaldi.debug android.permission.POST_NOTIFICATIONS` çalıştır. Ardından `adb shell am instrument -w app.kimdekaldi.debug.test/app.kimdekaldi.SmokeInstrumentation` komutunu çalıştır.

Newsreader, [SIL Open Font License](assets/fonts/OFL.txt) ile dağıtılır.
