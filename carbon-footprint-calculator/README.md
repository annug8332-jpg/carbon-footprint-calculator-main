# Carbon Footprint Calculator

A web app where students enter their weekly activities (bus travel, meals, electricity use and so on), see the CO₂e they produce, save scenarios, compare two weeks, and get simple tips to reduce their footprint.

**Live demo:** `https://<your-project>.vercel.app`
**API:** `https://<your-service>.onrender.com/api/health`

## Features
- Live CO₂e calculation using a table of emission factors (shown on the Methodology page)
- Register / log in with email and password, or **Continue with Google**
- Save, view and delete your own scenarios (each user only sees their own)
- Compare two scenarios and see how much CO₂e you save
- Tips for reducing emissions (clearly labelled as simple fixed rules, not a live AI)

## Tech stack
| Part | Technology | Hosted on |
|---|---|---|
| Frontend | Plain HTML, CSS and JavaScript (`frontend/index.html`) | Vercel |
| Backend | Node.js + Express (`backend/`) | Render |
| Database | MongoDB | MongoDB Atlas |
| Auth | JWT, bcrypt, Google Sign-In | n/a |

```
Browser --> Vercel (frontend/) --/api/* rewrite--> Render (backend/) --> MongoDB Atlas
```

## Project structure
```
carbon-footprint-calculator/
├── frontend/
│   ├── index.html        the whole UI
│   └── vercel.json       forwards /api/* to the Render backend
├── backend/
│   ├── src/
│   │   ├── server.js     starts the server
│   │   ├── app.js        all API routes
│   │   ├── db.js         MongoDB connection and indexes
│   │   ├── calc.js       emission calculation
│   │   ├── catalog.js    activity types and default factors
│   │   ├── suggestions.js  tips (fixed rules)
│   │   ├── decimal.js    exact decimal maths
│   │   └── seed.js       loads factors / optional demo data
│   ├── test/api.test.js  automated tests
│   ├── package.json
│   └── .env.example
├── render.yaml           optional Render blueprint
├── DEPLOYMENT.md         step-by-step deployment guide
└── README.md
```

## Run it locally
You need Node 18+ and a MongoDB (a free Atlas cluster or a local `mongod`).

```bash
cd backend
cp .env.example .env        # then fill in the values below
npm install
npm start                   # API on http://localhost:3000
```

Then serve the `frontend/` folder with any static server and proxy `/api` to port 3000 (or simply deploy it, see `DEPLOYMENT.md`).

### Environment variables (backend)
| Variable | Required | Description |
|---|---|---|
| `MONGODB_URI` | yes | MongoDB Atlas connection string |
| `MONGODB_DB` | no | Database name (default `carbon_footprint`) |
| `JWT_SECRET` | yes | Long random string (16+ characters) used to sign login tokens |
| `GOOGLE_CLIENT_ID` | no | Turns on "Continue with Google" |
| `PORT` | no | Defaults to 3000 |

Never commit your real `.env` file. It is already in `.gitignore`.

## API overview
| Method | Route | Login needed | Purpose |
|---|---|---|---|
| GET | `/api/health` | no | Health check |
| GET | `/api/config` | no | Tells the frontend the Google Client ID (if set) |
| POST | `/api/register` | no | Create an account |
| POST | `/api/login` | no | Log in with email and password |
| POST | `/api/google-login` | no | Log in with a Google token |
| GET | `/api/me` | yes | Current user |
| GET | `/api/factors` | no | Emission factor table |
| POST | `/api/calculate` | no | Preview a calculation (nothing saved) |
| GET / POST | `/api/scenarios` | yes | List / save your scenarios |
| GET / DELETE | `/api/scenarios/:id` | yes | Read / delete one scenario |
| GET | `/api/compare` | yes | Compare two scenarios |
| POST | `/api/suggestions` | yes | Tips for a scenario |

## Database
Collections are created automatically on first start:
- `users`: name, email (unique), password hash or Google id
- `scenarios`: label, week, activities (stored inside the scenario)
- `factors`: emission factors with source and version

You can view the data in MongoDB Atlas under **Browse Collections**.

## Tests
```bash
cd backend
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test
```
Each test uses a temporary database that is deleted afterwards.

## Deployment
See [DEPLOYMENT.md](DEPLOYMENT.md) for the full steps: GitHub, MongoDB Atlas, Render, Vercel and Google sign-in.

## Notes
- Render's free plan sleeps after about 15 minutes idle, so the first request can take 30 to 60 seconds.
- Emission factors are sample values for learning, not official figures. Check the source column on the Methodology page before relying on them.

## Author
`<Your name>` - `<your college / course>`
