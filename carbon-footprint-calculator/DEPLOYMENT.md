# Deployment guide: MongoDB Atlas + Render + Vercel

```
Browser ──> Vercel (frontend/)  ──/api/* rewrite──>  Render (backend/)  ──>  MongoDB Atlas
```

The frontend calls `/api/...` on its own domain. Vercel forwards those calls to Render
(see `frontend/vercel.json`), so there is no CORS setup and the frontend code is unchanged.

Do the steps in this order, because each one needs a value from the previous one.

## 0. Push the project to GitHub
```bash
cd carbon-footprint-calculator
git init && git add . && git commit -m "Initial commit"
# create an empty repo on github.com, then:
git remote add origin https://github.com/<you>/carbon-footprint-calculator.git
git branch -M main && git push -u origin main
```
`.env` is git-ignored. Never commit real secrets.

## 1. MongoDB Atlas (database)
1. Sign up at mongodb.com/atlas and create a **free (M0)** cluster.
2. **Database Access** -> Add Database User -> username + password (autogenerate, copy it). Role: *Read and write to any database*.
3. **Network Access** -> Add IP Address -> **Allow access from anywhere (0.0.0.0/0)**. Render's free tier has no fixed IP, so this is required.
4. **Clusters -> Connect -> Drivers** -> copy the connection string:
   `mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`
   Replace `<password>` with your real password. If it has special characters (`@ : / ?`), URL-encode them.

Collections and indexes are created automatically on first start. You do not create tables.

## 2. Render (backend)
1. render.com -> **New -> Web Service** -> connect your GitHub repo.
2. Settings:
   - **Root Directory:** `backend`
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
   - **Instance type:** Free
3. **Environment** variables:

   | Key | Value |
   |---|---|
   | `MONGODB_URI` | the Atlas string from step 1 |
   | `MONGODB_DB` | `carbon_footprint` |
   | `JWT_SECRET` | long random string, e.g. output of `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
   | `NODE_VERSION` | `22` |

   (Alternatively use **New -> Blueprint**; the repo's `render.yaml` sets this up for you. You still paste `MONGODB_URI` by hand.)
4. Deploy. In the logs you should see `Seeded 6 sample emission factors.` then `API listening on port ...`.
5. Open `https://<your-service>.onrender.com/api/health`. It should return `{"ok":true}`.
   Also check `/api/factors`, which should list 6 factors.

Copy your Render URL for the next step.

## 3. Vercel (frontend)
1. Edit `frontend/vercel.json` and replace `YOUR-RENDER-SERVICE.onrender.com` with your real Render host. Commit and push.
2. vercel.com -> **Add New -> Project** -> import the repo.
3. Settings:
   - **Root Directory:** `frontend`
   - **Framework Preset:** Other
   - Build Command / Output Directory: leave empty (it is plain HTML)
4. Deploy, then open the Vercel URL.

## 4. Test it
- The Methodology page loads the factor table (proves Vercel -> Render -> Atlas works).
- Register an account, save a scenario, refresh, and log in again. The data should still be there.
- In Atlas -> Browse Collections you should see `users`, `scenarios`, `factors`.

Optional demo data (run on your own computer, once):
```bash
cd backend && npm install
MONGODB_URI="<your atlas string>" npm run seed -- --demo
# login: demo@college.edu / demo12345
```

## Things to know
- **Cold starts:** Render's free tier sleeps after ~15 min idle, so the first request can take 30-60 s. The frontend may show "Cannot reach the server" once; retry.
- **Changing the Render URL** means editing `vercel.json` and redeploying the frontend.
- **Running locally:** `cd backend && cp .env.example .env`, fill it in, then `npm install && npm start` (Node 20+ can use `node --env-file=.env src/server.js`). To use the frontend locally, serve `frontend/` and point a proxy at port 3000, or simply deploy.
- **Tests** need a MongoDB: `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test` (each test uses a throwaway database).
- **Security:** keep `JWT_SECRET` private; changing it logs everyone out. For a real product, restrict the Atlas network access list instead of 0.0.0.0/0 (needs a paid Render plan with static outbound IPs).
