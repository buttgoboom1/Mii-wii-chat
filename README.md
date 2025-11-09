miiwiichat — Render server deploy

This folder contains a Node.js server ready to deploy to Render (or similar Node hosts).

Steps to deploy on Render.com:
1. Create a new Web Service on Render.
2. Connect your GitHub repo or choose manual deploy from a ZIP (upload this folder as a Git repo).
3. Set the Build Command: (optional) leave blank; Render will run `npm install`.
4. Set Start Command: `npm start`
5. Set Environment Variables:
   - PORT (Render sets this automatically)
   - JWT_SECRET (change from default)
6. Deploy. After deploy, note your service URL (e.g., https://miiwiichat-server.onrender.com).
7. Edit your Netlify client's index.html API_BASE to that URL.

Security notes:
- Change JWT_SECRET before production.
- Consider using PostgreSQL for production; SQLite is for zero-config testing only.
- Enable HTTPS (Render provides HTTPS by default).
