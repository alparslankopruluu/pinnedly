# Firebase Kurulum Rehberi (Pinnedly)

Proje backend'i **Supabase'ten Firebase'e** taşındı. Eski Supabase dosyaları
`_archive_supabase/` altında duruyor (referans için). Bu rehber Firebase'i
sıfırdan çalışır hale getirmek içindir.

## 1. Firebase projesi oluştur

1. https://console.firebase.google.com → **Add project**.
2. Proje adı: `pinnedly` (veya istediğin).
3. Oluştuktan sonra **Build → Authentication → Get started**.
4. **Build → Firestore Database → Create database** (production mode).

## 2. Auth sağlayıcılarını aç

Authentication → **Sign-in method**:

- **Email/Password** → Enable.
- **Apple** → Enable (iOS için; `app.json`'da `usesAppleSignIn: true` zaten var).
  Apple Developer hesabında Service ID + key gerekir.
- (Opsiyonel) **Google** → Enable.

## 3. Web app config'i al

Project settings (⚙️) → **General** → *Your apps* → **Web** (</>) ekle.
Çıkan `firebaseConfig` değerlerini `.env` dosyasına yaz:

```
cp .env.example .env
```

`.env` içeriği:

```
EXPO_PUBLIC_FIREBASE_API_KEY=...
EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=pinnedly.firebaseapp.com
EXPO_PUBLIC_FIREBASE_PROJECT_ID=pinnedly
EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET=pinnedly.appspot.com
EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
EXPO_PUBLIC_FIREBASE_APP_ID=...
```

> `.env` zaten `.gitignore`'da. Bu değerler "gizli" değildir (güvenlik kuralları
> korur) ama repoyu temiz tutmak için env'de tutuyoruz.

## 4. Güvenlik kurallarını deploy et

`firestore.rules` dosyası RLS politikalarının Firestore karşılığıdır.

```
npm i -g firebase-tools
firebase login
firebase use --add        # pinnedly projesini seç
firebase deploy --only firestore:rules
```

Veya Console → Firestore → **Rules** sekmesine `firestore.rules` içeriğini yapıştır.

## 5. Bağımlılıkları kur ve çalıştır

```
bun install         # veya npm install
bun run start       # rork/expo başlatır
```

## 6. Veri modeli (Firestore koleksiyonları)

Tüm koleksiyonlar top-level, doküman alanları **snake_case**:

| Koleksiyon | Anahtar alanlar |
|------------|-----------------|
| `profiles/{uid}` | handle, display_name, avatar_url, bio, is_verified, follower_count, following_count, email, created_at, updated_at |
| `projects/{id}` | title, description, cover_image, deadline, owner_id, visibility, created_at, updated_at |
| `tasks/{id}` | title, status, due_date, notes, project_id, assigned_to, created_by, created_at, updated_at |
| `project_members/{id}` | project_id, user_id, role, permission, invited_by, joined_at |
| `bookmarks/{id}` | url, title, description, image_preview, owner_id, visibility, ... |
| `notes/{id}` | title, markdown, owner_id, visibility, created_at, updated_at |
| `todos/{id}` | title, description, completed, priority, due_date, project_id, note_id, owner_id |
| `bookmark_lists/{id}` | name, description, is_public, owner_id, follower_count |
| `list_followers/{id}` | list_id, user_id, created_at |
| `shares/{id}` | entity_id, entity_type, user_id, permission, created_by, created_at |

Profil dokümanı `uid` ile anahtarlanır; diğerleri otomatik id.

## 7. Bilinen sınırlamalar (SPEC.md Faz 4)

- **İşbirliği (collaboration) sahibe dayalı.** Görev düzenleme yalnızca proje
  sahibine açık. Tam ortak düzenleme için `project_members`'ı
  `/projects/{pid}/members/{uid}` alt-koleksiyonuna taşıyıp kuralları genişlet.
- **Mobil ağ algılama** henüz yok (`@react-native-community/netinfo` eklenecek).
  Şu an mobilde her zaman "online" varsayılıyor; Firestore hatası olursa local
  cache'e düşülüyor.
- **Şifreleme** uygulanmadı (eski dokümandaki AES-256 iddiası sahteydi).
- **Kullanıcı arama** Firestore'da client-side filtreyle yapılıyor (ILIKE yok).
  Çok büyük kullanıcı tabanında Algolia/extension gerekir.
- **Composite index gerekmemesi için** sıralamalar client-side yapılıyor.
