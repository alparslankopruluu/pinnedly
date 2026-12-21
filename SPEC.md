# Pinnedly — Geliştirme Spec'i (Canlı Doküman)

> Bu dosya **ilerledikçe güncellenir**. Her tamamlanan iş işaretlenir, kararlar buraya yazılır.
> Son güncelleme: 15 Haziran 2026 — Durum: **Firebase migrasyonu + auth/onboarding gate kod olarak tamam.** Sıra: Firebase projesini bağlayıp cihazda test.

---

## 0. Kararlar

| # | Karar | Durum | Not |
|---|-------|-------|-----|
| K1 | **Backend: Firebase mi, Supabase mı?** | ✅ **Firebase seçildi** | Supabase arşivlendi (`expo/_archive_supabase/`). Migrasyon yapıldı. |
| K2 | Gerçek şifreleme gerekli mi? | ⏳ | Doküman AES-256 diyordu, kodda yoktu; placeholder kaldırıldı. Gerekirse Faz 4. |
| K3 | tRPC/Hono katmanı kalsın mı? | ⏳ | Şu an kullanılmıyor (iskelet). Kaldırılması öneriliyor. |
| K4 | Google Sign-In eklenecek mi? | ⏳ | Firebase Auth ile kolay; istenirse eklenir. |

---

## 1. Hedef

Pinnedly'i "ekranlar hazır ama bağlı değil" durumundan, **gerçek auth + onboarding + çalışan backend + offline sync** ile uçtan uca çalışan bir uygulamaya getirmek.

---

## 2. Mimari Kararlar (kesinleşenler buraya)

- Frontend: React Native + Expo Router + TypeScript + Zustand. (değişmiyor)
- State: context-hook tabanlı store'lar. (değişmiyor)
- Offline: `sync-engine` + AsyncStorage + repository pattern. (korunacak; backend adaptörü değişebilir)
- Backend: **(K1 ile belirlenecek)**

---

## 3. Yapılacaklar (öncelik sırası)

### Faz 0 — Karar & Hazırlık ✅
- [x] K1 kararı alındı (**Firebase**).
- [x] Secret'lar `.env`'e taşındı; `lib/firebase.ts` `EXPO_PUBLIC_FIREBASE_*` env okuyor.
- [x] `.env.example` eklendi.

### Faz 1 — Auth akışını devreye al ✅ (kod)
- [x] Kök `_layout.tsx`'e auth + onboarding gate eklendi (`useProtectedRoute`): onboarding görülmedi → `/onboarding`; giriş yok → `/(auth)/welcome`; var → `/(tabs)`. Splash gate hazır olunca kapanıyor.
- [x] `useAuthStore`'daki sahte `test-user-123` kaldırıldı; Firebase `onAuthStateChanged` tek kaynak.
- [x] `AuthRepository.initialize()` artık profili gerçekten yüklüyor (+`onAuthChange`).
- [ ] `index.tsx`'teki yorumlu `useAuth` (kozmetik; gate zaten koruyor) — opsiyonel.
- [ ] Oturum kalıcılığı cihazda test (kapat-aç) — Firebase bağlanınca.

### Faz 2 — Onboarding ✅ (kod)
- [x] `OnboardingProvider` kök ağaca eklendi.
- [x] Onboarding ekranındaki "giriş yoksa welcome'a at" bug'ı kaldırıldı; bitince auth'a/tabs'a gidiyor.
- [ ] Onboarding içerik tekrarı (onboarding.tsx vs store) — tek kaynağa indirgenecek (küçük temizlik).
- [ ] "İlk açılışta bir kez" mantığı cihazda doğrula (AsyncStorage `pinnedly_onboarding`).

### Faz 3 — Firebase backend ✅ (kod)
- [x] `firebase` SDK eklendi (`package.json`), `@supabase/supabase-js` kaldırıldı.
- [x] `lib/firebase.ts`: app + Auth (RN AsyncStorage persistence) + Firestore.
- [x] `AuthRepository` → Firebase Auth (email/şifre, Apple, şifre sıfırlama, profil, arama).
- [x] `sync-engine` → Firestore (owner-scoped sorgular, offline kuyruk korundu).
- [x] `BookmarkListRepository` + `SharingRepository` → Firestore.
- [x] `ProjectRepository` + `TodoRepository`'deki `supabase.auth.getUser()` → `auth.currentUser`.
- [x] `firestore.rules` yazıldı (RLS karşılığı).
- [x] Supabase dosyaları `expo/_archive_supabase/`'e taşındı.
- [x] Doküman alanları snake_case korundu → mapping/ekran kodu değişmedi.
- [ ] **Firebase projesi oluştur + `.env` doldur + rules deploy** (kullanıcı tarafı — `FIREBASE_SETUP.md`).

### Faz 4 — Offline sağlamlaştırma
- [ ] `@react-native-community/netinfo` ile gerçek mobil ağ algılama (şu an mobilde online varsayılıyor).
- [ ] (K2) gerekirse gerçek şifreleme (expo-secure-store + crypto).
- [ ] **Collaboration:** `project_members`'ı `/projects/{pid}/members/{uid}` alt-koleksiyonuna taşıyıp kuralları genişlet (ortak görev düzenleme için).
- [ ] Çakışma/sync senaryoları test edilir.

### Faz 5 — Eksik akışlar & temizlik
- [ ] Settings gerçek kalıcılığa bağlanır (tema/font app geneline uygulanır).
- [ ] (K3) tRPC tamamlanır veya kaldırılır.
- [ ] (K4) Google Sign-In (Firebase Auth ile).
- [ ] Logout → `clearLocalData` + auth gate'e dönüş doğrulanır.

### Faz 6 — Kalite
- [ ] Temel testler (auth, sync-engine, repository).
- [ ] `bun install` + `expo lint` + cihazda uçtan uca akış.
- [ ] Manuel uçtan uca (onboarding → kayıt → veri ekle → offline → online sync → logout).

---

## 4. Tamamlananlar (Changelog)

| Tarih | İş | Not |
|-------|----|-----|
| 2026-06-15 | Repo klonlandı, analiz yapıldı, `ANALIZ.md` + `SPEC.md` oluşturuldu | `pinnote/pinnedly/` altına kopyalandı |
| 2026-06-15 | **Firebase migrasyonu** | lib/firebase.ts, sync-engine, AuthRepository, BookmarkList/Sharing/Project/Todo repo'ları Firestore'a; auth+onboarding gate; firestore.rules; FIREBASE_SETUP.md; Supabase arşivlendi. Firebase API'leri gerçek tiplerle doğrulandı, tüm değişen dosyalar temiz parse oldu. |

---

## 5. Bilinen Riskler / Notlar

- Firebase'e geçiş, mevcut Supabase backend kodunun (~%90'ı) yeniden yazımı demek — efor/fayda dengesi K1'de değerlendirilmeli.
- Migration'ın canlı Supabase projesinde çalışıp çalışmadığı belirsiz; "tablo yok" hataları dokümanlarda geçiyor.
- Gömülü Supabase anon key commit geçmişinde — gerçek gizli (service) key değil ama yine de rotasyon/.env önerilir.
- Bu sandbox'tan Supabase/Firebase canlı bağlantısı kurulamaz; o adımlar senin tarafında veya CI'da yapılır.
