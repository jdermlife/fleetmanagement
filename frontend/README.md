# Fleet Management System

Production-grade fleet management platform with enterprise security features.

## Features

- JWT authentication with PBKDF2 password hashing
- Role-based access control (RBAC) with granular permissions
- PostgreSQL database with connection pooling
- Audit logging for compliance
- Rate limiting protection
- Security headers (HSTS, CSP, X-Frame-Options)
- OpenAPI/Swagger documentation

## Setup

### Prerequisites

- Python 3.8+ and pip (for backend)
- Node.js 16+ and npm (for frontend)
- PostgreSQL connection (Neon cloud, local instance, or other provider)

### Backend

1. Navigate to `backend`
2. Create a virtual environment: `python -m venv venv`
3. Activate it:
   - **Windows**: `venv\Scripts\activate`
   - **macOS/Linux**: `source venv/bin/activate`
4. Install dependencies: `pip install -r requirements.txt`
5. Set environment variables:
   ```bash
   # Windows PowerShell:
   $env:DATABASE_URL = "postgresql://user:password@host:5432/database"
   $env:SECRET_KEY = "your-32-char-secret-key"
   
   # macOS/Linux:
   export DATABASE_URL="postgresql://user:password@host:5432/database"
   export SECRET_KEY="your-32-char-secret-key"
   ```
6. Initialize the database: `python setup_db.py`
7. Start the API: `python -m app.main`

The backend runs on `http://localhost:5000`.

### Frontend

1. Navigate to `frontend`
2. Install dependencies: `npm install`
3. Create a `.env.local` file:
   ```
   VITE_API_URL=http://localhost:5000
   VITE_GOOGLE_ALLOWED_HOSTS=localhost,127.0.0.1,fleetmanagement.vercel.app,staging.fleetmanagement.vercel.app,fleetmanagement-flame.vercel.app,filscore-ai.quantech.international,www.filscore-ai.quantech.international
   VITE_PAYMENT_DEFAULT_CHANNEL=Bank Transfer
   VITE_PAYMENT_BANK_NAME=Your Bank Name
   VITE_PAYMENT_BANK_ACCOUNT_NAME=Your Business Name
   VITE_PAYMENT_BANK_ACCOUNT_NO=000000000000
   VITE_PAYMENT_GCASH_NUMBER=09XXXXXXXXX
   VITE_PAYMENT_GCASH_NAME=Your GCash Name
   VITE_PAYMENT_MAYA_NUMBER=09XXXXXXXXX
   VITE_PAYMENT_MAYA_NAME=Your Maya Name
   VITE_PAYMENT_SUPPORT_EMAIL=support@example.com
   VITE_GOOGLE_CLIENT_ID=your-google-oauth-web-client-id
   VITE_APPLE_CLIENT_ID=your-apple-service-id
   ```
4. Start the dev server: `npm run dev`

The frontend runs on `http://localhost:5173`.

### Mobile (Capacitor)

1. Build and sync web assets into native projects:
   ```bash
   npm run mobile:sync:android
   # or
   npm run mobile:sync:ios
   ```
2. Open Android project in Android Studio:
   ```bash
   npm run mobile:android
   ```
3. Open iOS project in Xcode (macOS required):
   ```bash
   npm run mobile:ios
   ```

Native project locations:
- Android: `frontend/android`
- iOS: `frontend/ios`

### Android Phone and Wear OS Synchronization

The phone (`android/app/build.gradle`) and watch (`android/wear/build.gradle`)
already include `com.google.android.gms:play-services-wearable:20.0.1`. Install both
apps on a paired Android phone and Wear OS watch with Google Play services. Both
apps must have the same application ID and signing certificate (including for
debug builds). The companion watch follows the phone's signed-in FILSCORE account;
it does not independently sign in or compare the devices' Google accounts.

Financial workflows automatically push updates through the Wearable Data Layer.
The phone merges partial updates into an account-scoped full snapshot. The watch
listens in the background and loads the latest Data Layer snapshot when opened.
Signing out or switching accounts publishes a reset so previous account values
are not retained. Updates queue through the Data Layer while disconnected; a
successful publish means queued, not confirmed watch delivery. Offline watches
retain their last snapshot until they reconnect, including after a phone logout.
Publish failures are logged and the saved snapshot is retried when the phone app
resumes. This does not fetch new server data while the phone app is closed.

After syncing Capacitor assets, use **Sync Project with Gradle Files** in Android
Studio, or from `frontend\android` on Windows run:

```powershell
.\gradlew.bat :app:assembleDebug :wear:assembleDebug :app:testDebugUnitTest
```

On paired devices, verify automatic updates with the watch open and closed,
disconnect/reconnect synchronization, watch relaunch, and logout/account switching
without retaining another account's scores.

### Native iOS Dashboard

The iPhone app opens to a SwiftUI dashboard before the Capacitor application. Face ID
or Touch ID is required before locally cached financial values are shown. The dashboard
contains the overall Financial Health ring, budget utilization, bill totals and late
payment status, and In A Glance metrics. **Open Full App** navigates to the existing
Capacitor application, and returning takes the user back to the native dashboard.

Dashboard values come from the latest app-group snapshot created by authenticated
financial workflows in the full app. Partial updates are merged so one workflow does
not erase values published by another. The dashboard locks again when the app enters
the background.

### iOS Receipt Scanning

The native iOS app can scan receipts from Budget & Expense Tracker Step 3. VisionKit
captures the document and Apple Vision performs OCR on-device. Users must review the
merchant, purchase date, amount, and expense category before posting. The scanned image
is not uploaded or retained; only the confirmed expense details are saved in the budget
draft.

### iOS Financial Threshold Notifications

The native iOS app schedules local notifications when overall expense utilization first
reaches 80% or 95% of the budget for a budget period, and when the overall Financial
Health ring reaches 90% (900 out of 1000) for a reporting month. Each threshold is
delivered once per profile and period. Siri may announce these notifications when the
user enables **Announce Notifications** for Financial Health FS in iOS Settings.

### Native iOS Experience

The iOS target also provides Home Screen and Lock Screen widgets, a privacy-sensitive
Financial Health snapshot, bill or budget Live Activities, Siri/App Intents shortcuts,
Spotlight entries, haptic feedback, native speech recognition, EventKit bill reminders,
Quick Look PDF preview and markup, the iOS share sheet, Keychain-backed secure values,
actionable threshold notifications, app icon badges, Universal Links, and background
refresh handoff to the authenticated autosave client. iPad builds support multiple scenes,
Split View orientations, pointer input, and Apple Pencil markup in Quick Look.

Before archiving on macOS, confirm that the App and Financial Health Widgets targets use
the same Apple team and App Group, enable Associated Domains for
`filscore-ai.quantech.international`, and verify that the deployed
`/.well-known/apple-app-site-association` response is reachable without redirects.
Run `npm run mobile:sync:ios`, then build both targets in Xcode and exercise widgets,
Live Activities, notification actions, Calendar permission, Speech permission, and PDF
markup on a physical iPhone and iPad.

### Android Banner Ads

Development Android builds use Google's official test banner and test app ID. For a release build:

1. The production banner ad unit is configured as `ca-app-pub-2001944410031596/5270129152`. Set `VITE_ADMOB_ANDROID_BANNER_ID` before running `npm run mobile:sync` only when a deployment needs to override it.
2. The Android AdMob app ID is configured as `ca-app-pub-2001944410031596~5389380784` in `android/gradle.properties` and is injected into the app manifest at build time.

The Android adaptive banner appears below the top navigation, with space reserved
so it does not cover page content. It is hidden on the landing, login,
registration, forgot-password, and reset-password screens, and while the account
menu is open. Navigation resizing and screen rotation reposition the banner.
Ads are requested only after consent permits them. Advertising is not enabled on
web or iOS. Rebuild and sync the Android assets before publishing this change.

### Android Date Entry

In the native Android phone app, all HTML date and month fields open a native
spinner/wheel dialog instead of a calendar. This also covers dynamically added
form rows and the Loan Repository date-picker buttons. Dates retain `YYYY-MM-DD`
format; month-only fields retain `YYYY-MM`. Minimum and maximum dates are
respected. **OK** applies the selection, **Clear** empties the field, and
**Cancel** or Back leaves it unchanged. Existing required-field validation and
autosaving remain in place. Web and iOS date controls are unchanged.

Rebuild the Android app after syncing web assets because this feature includes a
registered native plugin. On a device, check birth dates, due dates, reporting
months, leap days, and bounded date filters, including cancellation and clearing.

## Authentication

Protected endpoints require a JWT token in the Authorization header:

```bash
curl -H "Authorization: Bearer <token>" http://localhost:5000/vehicles
```

### Default Roles

- **Admin**: Full access to all resources
- **Manager**: Read/write vehicles, fuel logs, drivers, scorecards, audit logs
- **Driver**: Read-only access to vehicles and fuel logs
- **Viewer**: Read-only access to vehicles and fuel logs

### Apple Sign-In Setup

To enable Apple Sign-In in the web UI:

1. Create an Apple Service ID in Apple Developer Console.
2. Enable Sign in with Apple for the Service ID.
3. Register every HTTPS frontend Return URL. Apple does not accept `localhost` or an IP address.
4. Set frontend env values:
   - `VITE_APPLE_CLIENT_ID=your-apple-service-id`
5. Ensure backend `APPLE_OAUTH_CLIENT_ID` matches `VITE_APPLE_CLIENT_ID`.
6. Register `/auth/apple/callback` for each deployed frontend origin in Apple Developer Console.

All builds use `VITE_API_URL` when it is configured. Production browser builds fall back to the
same-origin `/api` proxy only when it is absent. OAuth callback URLs are derived from
`window.location.origin`, so changing frontend domains does not require a frontend code change.

For first-time Apple sign-in, users must select subscriber type and lender data-sharing preference.

## API Endpoints

### Authentication
- `POST /auth/login` - Authenticate user
- `POST /auth/logout` - Logout user
- `POST /auth/register` - Register new user
- `POST /auth/refresh` - Refresh JWT token

### Core API
- `GET /health` - Health check
- `GET /database/status` - Database connection status
- `GET /vehicles` - List vehicles
- `POST /vehicles` - Create vehicle
- `GET /fuel-logs` - List fuel logs
- `GET /audit-logs` - List audit trail
- `POST /credit-score` - Calculate credit score

## Verification

- Backend tests: `python -m unittest discover -s tests -v`
- Frontend lint: `npm run lint`
- Frontend build: `npm run build`

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| DATABASE_URL | PostgreSQL connection string | Required |
| SECRET_KEY | JWT signing key (32+ chars) | Auto-generated |
| TOKEN_EXPIRY_HOURS | JWT expiration time | 24 |
| RATE_LIMIT_REQUESTS | Max requests per window | 100 |
| RATE_LIMIT_WINDOW | Rate limit window (seconds) | 60 |
| VITE_PAYMENT_DEFAULT_CHANNEL | Default channel shown on the subscription payment page | Bank Transfer |
| VITE_PAYMENT_BANK_NAME | Bank name shown on the subscription payment page | Placeholder |
| VITE_PAYMENT_BANK_ACCOUNT_NAME | Bank account name shown on the subscription payment page | Placeholder |
| VITE_PAYMENT_BANK_ACCOUNT_NO | Bank account number shown on the subscription payment page | Placeholder |
| VITE_PAYMENT_GCASH_NUMBER | GCash number shown on the subscription payment page | Placeholder |
| VITE_PAYMENT_GCASH_NAME | GCash account name shown on the subscription payment page | Placeholder |
| VITE_PAYMENT_MAYA_NUMBER | Maya number shown on the subscription payment page | Placeholder |
| VITE_PAYMENT_MAYA_NAME | Maya account name shown on the subscription payment page | Placeholder |
| VITE_PAYMENT_SUPPORT_EMAIL | Support contact shown on the subscription payment page | Placeholder |
| VITE_GOOGLE_CLIENT_ID | Google OAuth Web client ID for Google Sign-In | Placeholder |
| VITE_APPLE_CLIENT_ID | Apple Service ID for Apple Sign-In | Placeholder |

## Security Notes

- All passwords are hashed with PBKDF2 (100,000 iterations)
- JWT tokens expire after 24 hours by default
- Rate limiting: 100 requests per 60 seconds per IP
- Security headers applied to all responses
- Audit logging captures all data mutations
