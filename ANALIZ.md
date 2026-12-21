# Pinnedly — Proje Analizi

> Hazırlanma tarihi: 15 Haziran 2026
> Kaynak: `alparslankopruluu/pinnedly` (eşi: `rork-pin---progress-app`, birebir aynı commit'ler)
> Stack: React Native + Expo (SDK 54), Expo Router, TypeScript, Zustand, Supabase, tRPC/Hono (iskelet), Rork AI Toolkit

---

## 1. Projenin Amacı

Pinnedly; **bookmark (yer imi), not, proje/görev ve todo** yönetimini tek uygulamada birleştiren, sosyal ve işbirliği özellikleri olan bir "kişisel üretkenlik + içerik kaydetme" uygulaması. Temel fikir: *"Önemli olanı kaydet, bir daha unutma."*

Ana yetenekler (hedeflenen):

- **Bookmarks:** URL, ekran görüntüsü, etiket, açılma sayısı takibi; herkese açık/özel listeler.
- **Projects:** Görevler (todo / in-progress / done), deadline, ilerleme halkası, çoklu üye/işbirliği.
- **Notes:** Markdown destekli notlar, bookmark/proje bağlama.
- **Todos:** Bağımsız görev takibi (öncelik, bitiş tarihi, projeye/nota bağlama).
- **Sosyal:** Kullanıcı arama, takip, liste keşfi, paylaşım gelen kutusu (share-inbox).
- **AI sohbet:** Rork AI Toolkit ile asistan ekranı.
- **Offline-first:** İnternet olmadan çalışma, sonra senkronizasyon.
- **Premium:** Abonelik modeli (PremiumModal, "Coming Soon" rozetleri).

---

## 2. Genel Durum — Özet

| Alan | Durum | Not |
|------|-------|-----|
| UI / Ekranlar | 🟢 Büyük ölçüde tamam | ~9.500 satır ekran kodu, çoğu özellik görsel olarak hazır |
| Veri katmanı (offline) | 🟢 Sağlam | Sync engine, repository pattern, AsyncStorage |
| Backend (Supabase) | 🟡 Kurulu ama bağlı değil | Şema/RLS hazır, kod yazılı, ama uygulamaya bağlanmamış |
| Auth (giriş/kayıt) | 🟡 Ekranlar + mantık var, **akışa bağlı değil** | Sahte "test-user" devrede |
| Onboarding | 🟡 Ekran var, **Provider mount edilmemiş** | Açılışta hiç gösterilmiyor |
| tRPC/Hono backend | 🔴 İskelet | Sadece örnek `hi` route'u |
| Şifreleme | 🔴 Sahte | Doküman AES-256 diyor, kodda placeholder |
| Testler | 🔴 Yok | Hiç test yok |
| Firebase | 🔴 Yok | İstendi; şu an Supabase var (bkz. Bölüm 6) |

**Kısa hüküm:** Senin "yok" dediğin şeylerin çoğu (backend, offline DB, onboarding, login) aslında **yazılmış ama devreye alınmamış**. İş büyük oranda "var olanı bağlama ve tamamlama"; sıfırdan yazma değil.

---

## 3. Ekran Ekran Analiz

### Kök / Navigasyon
- **`app/_layout.tsx`** — Kök layout. **Kritik sorun:** Yorumda yazdığı gibi auth/onboarding kontrolü kaldırılmış ("bundling loop'u önlemek için"). Uygulama doğrudan `(tabs)`'a açılıyor. Auth gate yok.
- **`app/(tabs)/_layout.tsx`** — Alt sekmeler: Home, Bookmarks, Projects, Notes, Todos, Profile. Header'da ayarlar/ekle butonları. Çalışıyor.

### Sekmeler `(tabs)/`
- **`index.tsx` (Home, 471 satır):** Aktivite akışı, hızlı erişim. `useAuth` satırı **yorum satırı** (209). Auth'a bağlı değil.
- **`bookmarks.tsx` (192):** `useBookmarkStore` ile offline veri. Liste + filtre.
- **`projects.tsx` (633):** En büyük ekran. Proje listesi, ilerleme, üyeler.
- **`notes.tsx` (174):** Not listesi, markdown önizleme.
- **`todos.tsx` (566):** Öncelik/durum filtreli todo yönetimi (`useTodoStore`).
- **`profile.tsx` (283):** Kullanıcı profili, istatistikler.

### Auth `(auth)/` — TAM YAZILMIŞ, BAĞLANMAMIŞ
- **`welcome.tsx`** — Karşılama; `isAuthenticated` ise `(tabs)`'a yönlendiriyor.
- **`sign-in.tsx`** — E-posta/şifre + Apple ile giriş. `signIn()` → `router.replace('/(tabs)')`.
- **`sign-up.tsx`** — Kayıt + Apple. `signUp()` çağırıyor.
- **`forgot-password.tsx`** — `resetPassword()` (Supabase e-posta sıfırlama).
- **`_layout.tsx`** — `initialRouteName="welcome"`. **Ama bu grup kök layout'tan hiç çağrılmıyor.**

### Diğer ekranlar
- **`onboarding.tsx`** — 4 adımlı tanıtım. **Sorun:** `useOnboarding()` kullanıyor ama `OnboardingProvider` kök ağaca mount edilmemiş → bu ekrana gidilirse çöker. Ayrıca onboarding metni hem burada hem store'da iki ayrı yerde tanımlı (tutarsızlık).
- **`ai-chat.tsx` (403):** Rork AI Toolkit asistanı.
- **`add-bookmark / add-project / add-note / add-todo`** — Modal ekleme ekranları.
- **`bookmark/[id] · project/[id] · note/[id] · profile/[id]`** — Detay ekranları.
- **`share-inbox.tsx` · `people-search.tsx` · `discover-lists.tsx` · `create-list.tsx` · `bookmark-list/[id].tsx`** — Sosyal/paylaşım akışı.
- **`settings.tsx`** — Kapsamlı ayarlar (tema, font, bildirim, veri dışa aktarma, hesap silme). Bazıları "Coming Soon".

---

## 4. Veri & Backend Katmanı

### Offline-first mimari — 🟢 İyi durumda
- **`services/sync-engine.ts`** — Tek instance. Offline kuyruk, otomatik retry (3 deneme), last-write-wins çakışma çözümü, 30 sn periyodik sync, ağ durumu dinleme (web'de tam, mobilde basit/eksik — `isOnline=true` sabit). AsyncStorage'da `local_<table>` ve `sync_queue`.
- **`repositories/`** — Auth, BookmarkList, Project, Sharing, Slug, Social, Todo repository'leri (toplam ~1.670 satır). Repository pattern düzgün.
- **`store/`** — Zustand + context hook store'ları (auth, offline, project, todo, settings, social, sharing, bookmark-list, onboarding, app — ~2.300 satır).
- **`providers/OfflineProvider.tsx`** — React Query + store provider'ları + bildirim yönlendirmesi.

### Supabase — 🟡 Hazır ama bağlı değil
- **`lib/supabase.ts`** — İstemci kurulu. **Güvenlik notu:** Proje URL ve anon key **koda gömülü ve commit edilmiş** (`fpdkpvzzduqnswrkdogd`). `.env`'e taşınmalı.
- **`supabase-migration.sql` (463 satır)** — Tüm tablolar + RLS politikaları + indeksler hazır: `profiles, bookmark_lists, list_followers, projects, tasks, project_members, bookmarks, notes, todos, shares`. Migration çalıştırılmış mı bilinmiyor (dokümanlar "tablo yok" hatalarından bahsediyor).
- **`AuthRepository.ts`** — signIn/signUp/signOut/Apple/resetPassword/profil/arama **tam yazılmış**. Ama `initialize()` içinde profil yükleme **yorum satırı** yapılmış → oturum olsa bile kullanıcı null kalıyor.

### tRPC / Hono — 🔴 İskelet
- `backend/hono.ts` + `backend/trpc/` sadece örnek `example.hi` route'u içeriyor. Gerçek iş mantığı Supabase'de; bu katman pratikte kullanılmıyor (Rork şablonundan kalma).

---

## 5. Eksik / Bozuk Akışlar

1. **Auth gate yok.** Kök layout doğrudan `(tabs)`'a açılıyor; giriş yapılmamış kullanıcı bile içeri giriyor.
2. **Sahte kullanıcı.** `useAuthStore` gerçek oturum bulamayınca `test-user-123` üretiyor → gerçek auth hiç zorunlu değil.
3. **`AuthRepository.initialize()` profili yüklemiyor** (kod yorumlanmış) → giriş yapan kullanıcı uygulamayı yeniden açınca tanınmıyor.
4. **Onboarding devre dışı.** `OnboardingProvider` mount edilmemiş; onboarding ekranına giden bağlantı da yok.
5. **Onboarding içeriği çift tanımlı** (`onboarding.tsx` vs `useOnboardingStore.ts`).
6. **Şifreleme sahte.** Doküman "AES-256" diyor; `sync-engine` içinde `encryptionKey = 'your-encryption-key-here'`, gerçek şifreleme yok.
7. **Mobil ağ algılama eksik.** Mobilde `isOnline` sabit `true`; gerçek bağlantı dinleyici yok (`@react-native-community/netinfo` yok).
8. **tRPC backend kullanılmıyor;** ya tamamlanmalı ya kaldırılmalı.
9. **Test yok**, **CI yok**.
10. **Sabit/commit'li secret'lar** (Supabase anon key).
11. **Settings çoğu "simülasyon"** (push/email toggle, export sahte; gerçek kalıcılık yok).

---

## 6. ⚠️ Firebase vs Supabase Kararı (senin için kritik)

Sen "backend için Firebase kullan" dedin. Ama proje **şu an baştan sona Supabase üzerine kurulu**: auth, Postgres şema, RLS, repository'ler ve sync engine sorguları hep Supabase API'sine bağlı.

İki yol var:

**A) Supabase'i tamamla (önerilen — hızlı):** Backend zaten ~%90 yazılı. Yapılacak iş sadece "bağlama": auth gate, gerçek kullanıcı yükleme, onboarding mount, migration'ı çalıştırma. Birkaç dosyalık değişiklik.

**B) Firebase'e geç (senin isteğin — büyük iş):** `AuthRepository` + 7 repository + `sync-engine` sorguları yeniden yazılır; Postgres+RLS yerine Firestore + Security Rules; `supabase-migration.sql` yerine Firestore koleksiyon yapısı; Apple/Google auth Firebase Auth'a taşınır. Bu, mevcut backend kodunun büyük kısmının çöpe gitmesi demek.

**Bu karar tüm sonraki işi belirliyor; SPEC.md'de açık soru olarak işaretledim ve sana soracağım.**

---

## 7. Önerilen Yol Haritası (özet)

1. **Karar:** Firebase mi, Supabase mı? (bloklayıcı)
2. Auth gate + gerçek kullanıcı yükleme + sahte kullanıcıyı kaldır.
3. Onboarding'i mount et ve akışa bağla; içerik tekrarını gider.
4. Secret'ları `.env`'e taşı.
5. Seçilen backend'i devreye al (migration çalıştır / Firestore kur).
6. Mobil ağ algılama (`netinfo`) + gerçek şifreleme (gerekiyorsa).
7. Settings'i gerçek kalıcılığa bağla.
8. Test + temizlik (kullanılmayan tRPC).

Detaylı ve canlı plan: **`SPEC.md`**.
