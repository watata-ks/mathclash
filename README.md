# MathClash

MathClash is a mental math arena for 2 to 12 players. React, Vite, Tailwind CSS, and Lucide power the interface. Express exposes authenticated REST endpoints, and Socket.IO synchronizes a single authoritative Node.js game server. Firebase Authentication supplies account sessions and the Firebase Admin SDK verifies ID tokens and writes Cloud Firestore records.

## Run locally

Use Node.js 22.12+ or 24 and npm. Run these commands from the MathClash directory in PowerShell.

```powershell
npm install
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
npm run dev
```

Open http://localhost:5173. The example settings enable local development sessions. Enter a display name per window. Accounts, history, and rankings in this mode live in the server process and reset on restart. Separate tabs can share a copied session when opened from an existing tab, so use an incognito window or a second browser profile.

For a single-server build, run `npm run build` and then `npm run server`. Express will serve the built client at http://127.0.0.1:3001. Rebuild after changing client environment settings. Set `NODE_ENV=production` and disable local mode on both sides before a real deployment.

## Configure Firebase

1. Create a Firebase project and register a Web app. Enable Email/Password in Authentication. For Google sign-in, enable the Google provider, configure its support email and authorized domains, and set `VITE_FIREBASE_GOOGLE=1`.
2. Create a Cloud Firestore database. Deploy the included rules and indexes with an authenticated Firebase CLI using `firebase deploy --only firestore --project YOUR_PROJECT_ID`. Client database access is denied. Express accesses Firestore through the Admin SDK.
3. Set `VITE_MATHCLASH_LOCAL=0` in `client/.env`. Fill in the four `VITE_FIREBASE_*` web configuration fields from the Firebase console. The client configuration is public.
4. Set `MATHCLASH_LOCAL=0` and `FIREBASE_PROJECT_ID` in `server/.env`. Supply Application Default Credentials through the runtime service identity, or set `GOOGLE_APPLICATION_CREDENTIALS` to an absolute path to the service account JSON outside the repository. Keep the key server-side.
5. Restart both processes. When using a custom local port, set `MATHCLASH_SERVER` to the Express URL and `CLIENT_URL` to the frontend origin. For a deployed build, use the public HTTPS origin as `CLIENT_URL` and proxy WebSocket upgrades to the same Express server.

`PORT` and `HOST` control the server listener. Correct answers decide the match winner. New players and existing players with no coin balance start with 2 coins. For each decisive match, every opponent transfers 1 coin to the winner. Ties leave balances unchanged. A player at zero cannot start another match and receives 2 coins 24 hours after reaching zero. Coin settlement and match persistence share the same Firestore transaction. Past matches keep their original winners and do not award coins retroactively.

Leaderboard order is by coin balance, with wins breaking ties. Rank thresholds are 5 for Mathematical Warrior, 10 for Elite, 15 for Master, 25 for Legend, and 35 for Wizard.

## Try group multiplayer

1. Sign in with separate accounts in separate browser profiles or devices. In local mode, use distinct development sessions.
2. Create a room, choose a player limit, and share the room code. Each player appears in the lobby on joining. Quick Play pairs two players.
3. Ready up on every device, then start as host with at least two players. Select an answer and check that the score cards update. Leave a question unanswered to check expiration.
4. Refresh one window during play to verify that the session restores its room and score. A player who stays disconnected for 30 seconds forfeits if the match is still running.
5. Compare results, history, statistics, and rankings. Open Match review for questions, correct answers, and flashcards. Every participant can reopen it from History. Select Rematch on all connected devices to return to the lobby with fresh scores.

## REST API

Protected routes require an Authorization header with a Bearer token. Use a Firebase ID token in Firebase mode or the token returned by local login during local development. Errors return a JSON object with an `error` message. Common statuses are 400 for invalid input, 401 for sign-in, 403 for denied room access, 404 for missing resources, 409 for room conflicts, and 429 for rate limiting.

| Method and path | Purpose |
| --- | --- |
| GET /api/health | Health check and local-mode indicator |
| POST /api/local/login | Local only. Accepts `{name}` and returns `{token}` |
| GET /api/users/me | Read or initialize your profile |
| PUT /api/users/me | Update `{username,displayName,bio}`. Bio is optional and limited to 280 characters |
| GET /api/users/:uid | Read a public player profile |
| GET /api/games/history | List your completed matches |
| GET /api/games/history/:gameId | Read a match you played |
| GET /api/games/stats | Read your profile statistics and match series |
| GET /api/leaderboard/:category? | Top 50 by coins, with wins breaking ties |
| POST /api/rooms | Create with `{difficulty,rounds,questionSeconds,maxPlayers}`. Returns 201 |
| GET /api/rooms/:roomCode | Read your room state |
| POST /api/rooms/:roomCode/join | Join the specified room |

Difficulty is easy, medium, or hard. Supported rounds are 5, 10, or 15. Question duration is 1 to 180 whole seconds, with a default of 10 seconds. Room capacity is 2 to 12 players including the host.

## Socket.IO events

Connect with `auth: {token}` and the WebSocket transport. Every client event takes an object and acknowledges with `{ok:true,data}` or `{ok:false,error}`.

| Client event | Payload |
| --- | --- |
| room:create | `{difficulty,rounds,questionSeconds,maxPlayers}` |
| room:join | `{code}` |
| room:quick | `{}` |
| room:leave | `{}` |
| room:ready | `{ready}` |
| match:start | `{}` |
| match:answer | `{roundId,answer}` |
| match:forfeit | `{}` |
| match:rematch | `{}` |

`room:state` pushes the lobby, countdown, round deadlines, player presence, scores, and results as they change. The snapshot includes the server timestamp so the client can display a synchronized countdown. `match:question` and `match:round-complete` mark round transitions. The question event includes four choices. Correct answers and recorded selections are available in the final result and history. `match:complete` carries the shared result and `match:saved` signals persistence to each participant. The server restores active membership after an authenticated reconnect.

Active rooms are in-memory and require a single server process. Completed Firebase matches use a Firestore transaction keyed by match ID to save the result and update all player profiles together. Transient write failures retry while the server is running. Restarting the server clears active rooms and pending in-memory retries.
