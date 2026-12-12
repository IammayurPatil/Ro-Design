# RO Design: deployment, cost and login plan

Prices were checked on **12 December 2026**, mostly from third-party listings. Check the provider's own page before paying.
Rupee figures use about ₹92.5 per US dollar and exclude GST unless stated.

## 1. Final plan and cost (up to 100 users)

**Plan:** one small server in India runs both the frontend and the backend, login with admin approval is built into the app (section 7), and Cloudflare Tunnel provides the address and HTTPS.

| Part | What is used | Assumed cost per year |
|---|---|---|
| Frontend | Served by the same server | ₹0 |
| Backend | 1 CPU / 2 GB server, about ₹800 per month | ₹9,600 |
| Login and admin approval | Built into the app | ₹0 |
| Approval emails | Free email plan | ₹0 |
| HTTPS and tunnel | Cloudflare | ₹0 |
| Domain `.in` | | ₹900 |
| GST at 18% | | about ₹1,900 |
| **Total** | | **about ₹12,400 per year (about ₹1,030 per month)** |

Keep a budget of ₹15,000 per year for price changes. The server size is an estimate for 100 registered users; it has not been load-tested.

**Cheaper choices:** Oracle's free server or your friend's server bring this down to about the price of the domain (about ₹900 to ₹1,100 per year), plus any fee you agree with your friend.

**Cloudflare's login gate is not suitable at 100 users.** It is free up to 50. Above that it is about $7 per user per month, probably for every user, which is about ₹65,000 per month for 100.

## 2. What you are deploying

- A web page (React, served by nginx) and a calculation service (Python FastAPI).
- No database. Each user's current project stays in their own browser, and they save project files to their own computer.
- It is a light program: 1 CPU and 1 to 2 GB RAM is enough for a few dozen users (estimate, not load-tested).
- **It has no login today.** Anyone who has the address can use it. Do not give out the address until a login is in place (section 6 for testing, section 7 for all users).

## 3. Do this before any deployment

1. **Commit and push** your latest changes. The server downloads the code from GitHub.
2. **Make sure the GitHub repository is private.** It holds the calculation constants and reference test reports.
3. **Keep the test files out of the server image.** In `backend/Dockerfile`, delete the line `COPY tests ./tests`.
4. In `docker-compose.yml`, make the app reachable only through the tunnel and restart it after a reboot:

```yaml
services:
  backend:
    restart: unless-stopped
    # ...keep the existing lines
  frontend:
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:80"   # replaces "8080:80"
    # ...keep the existing lines
```

5. **Check your rights to publish.** The app reproduces another vendor's design software, and many constants are marked provisional in the README. Keep it private to approved users, and keep the disclaimer on reports.

> The Docker build has not been tested on this computer (Docker is not installed here). Run `docker compose up --build` once on the server and check the pages before sharing the address.

## 4. Cost comparison

### Server options

| Option | Monthly | Good | Watch out for |
|---|---|---|---|
| Oracle Cloud Always Free (ARM, up to 2 CPU / 12 GB) | ₹0 | Free and powerful enough | Needs a card to sign up. A free server can be **taken back if idle for 7 days** (CPU, network and memory all under 20%), which a small app like this can easily be. Free capacity is not always available. |
| Friend's server | ₹0 rent | No new hardware | Depends on their power, internet and goodwill |
| VyomCloud (Delhi NCR), 1 CPU / 2 GB | about ₹360 | Cheapest paid option found | Small provider; I have not verified its reliability |
| E2E Networks (India), 1 CPU / 2 GB | about ₹800 | Indian company | |
| Vultr Bangalore, 1 CPU / 2 GB | about ₹1,130 with GST | Well-known provider, in India | Costs more |
| Hetzner CX23, 2 CPU / 4 GB | about ₹650 | Good value | No India location, so pages respond a little slower |
| Render free plan | ₹0 | No server to manage | Sleeps after 15 minutes idle and takes about a minute to wake. Needs a different setup from the steps below. |

### Other costs

| Item | Cost |
|---|---|
| Domain `.in` | about ₹580 first year, about ₹900 per year after |
| Domain `.com` | about ₹1,030 per year |
| Cloudflare Tunnel, HTTPS certificate | ₹0 |
| Cloudflare Access login gate | ₹0 up to 50 users; about $7 per user per month above that, so not for 100 users |
| Login built into the app (section 7) | No extra hosting cost |

You can test without a domain using a Cloudflare "Quick Tunnel". Its address changes on every restart and it is meant for testing only.

## 5. Deployment steps

### 5.1 On a cloud server (Oracle or paid VPS)

1. Create a server with **Ubuntu 24.04**. Log in with an SSH key, not a password.
2. Close everything except SSH. The tunnel needs no open web ports.

```bash
sudo ufw allow OpenSSH
sudo ufw enable
```

3. Install Docker and download the code. For a private repository, add a read-only **deploy key** on GitHub first.

```bash
curl -fsSL https://get.docker.com | sudo sh
git clone git@github.com:<your-account>/Ro-Design.git
cd Ro-Design
```

4. Start the app and check it:

```bash
sudo docker compose up -d --build
curl -I http://127.0.0.1:8080
```

5. Set up the address (section 5.3).

### 5.2 On your friend's server

**Ask these first:**

- Is it on 24×7? Is there a UPS or inverter for power cuts?
- Is it Linux (preferred) or Windows?
- Is there at least 2 GB of free RAM and 20 GB of free disk?
- What happens if they are away, or the machine needs a restart?

You do **not** need a static IP or router port forwarding. The tunnel connects outwards from their machine.

**Agree these in writing, even if it is informal:**

- Your friend has full access to the machine, so **they can read your source code and constants**. Only do this if you trust them with that.
- Who can log in, and who restarts it when it goes down.
- That the code stays yours, and they delete it if you move away.
- Any monthly payment.

**Steps:**

- **Linux:** follow section 5.1 from step 3. Ask your friend before changing any firewall settings, because other things may be running on the machine.
- **Windows:** install Docker Desktop and Git, turn off sleep, set Docker Desktop to start at sign-in, then run `docker compose up -d --build` in the project folder.

**Electricity**, assuming ₹8 per unit and a machine switched on only for this app:

| Machine | Approximate extra cost per month |
|---|---|
| Already on 24×7 | Almost nothing |
| Mini PC (10 to 20 W) | ₹60 to ₹120 |
| Desktop PC (50 to 80 W) | ₹290 to ₹470 |

### 5.3 Address, HTTPS and access control (same for every server)

1. Buy a domain and add it to a free Cloudflare account (point the domain's nameservers to Cloudflare).
2. In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels** and create a tunnel.
3. Run the install command it shows you on the server.
4. Add a public hostname, for example `ro.yourdomain.in`, pointing to `http://localhost:8080`.
5. Under **Access → Applications**, add the same hostname and allow only the email addresses you approve.
6. Open the address on your phone. You should be asked for your email and a one-time code before the app appears.

Cloudflare sometimes renames these menus.

## 6. Testing with up to 50 users, without writing code

Step 5 above already works as approval:

1. A user asks you for access.
2. You add their email to the Access policy (this is the approval).
3. They sign in with a code sent to that email.
4. To block them, remove the email.

Use this to test while the app's own login is being built: free up to 50 users, no passwords for you to protect, and nothing to build.

**Limit:** users cannot register themselves, and the app does not know who is using it.

## 7. Login and admin approval inside the app

This is what you need for 100 users. It also gives self-registration, roles and usage records.

### Flow

```
Register → Pending → Admin approves → Active → (Admin can disable)
                  ↘ Admin rejects
```

### Screens

| Screen | What it does |
|---|---|
| Login | Email and password |
| Register | Name, company, email, password |
| Waiting for approval | Shown until an admin approves |
| Admin: users | List, approve, reject, disable, reset password |

### Data (one SQLite file, no separate database server)

| Table | Fields |
|---|---|
| `users` | id, name, company, email (unique), password_hash, role (`admin` / `user`), status (`pending` / `active` / `rejected` / `disabled`), created_at, approved_by, approved_at |
| `sessions` | token, user_id, created_at, expires_at |
| `audit_log` | who did what, and when |

### Security rules

- Store passwords only as **argon2** or bcrypt hashes.
- Keep the session in an `HttpOnly`, `Secure`, `SameSite` cookie.
- Every `/api/` route except register, login and health must require an **active** user. Checking only in the page is not enough.
- Limit repeated login attempts.
- Create the first admin from a command on the server, never from the public register page.

### Extras and costs

- **Mail approval:** on registration the admin gets an email with a link to the admin page, and the user gets an email once approved. Approve on the page after logging in, not by a one-click link in the mail, because mail scanners can open links by themselves.
- **Email service:** Resend (100 a day, 3,000 a month free) or Brevo (about 300 a day free, with their branding) is enough for 100 users.
- **Backups:** copy the SQLite file daily to another place. Keep it outside the Docker container (in a volume) so updates do not erase it.
- **Shared computers:** the current project is stored in the browser, so log-out should clear it.
- **Saving projects on the server** per user is a separate, later feature.
- **Hosting cost:** no change. The same small server is enough.

You can keep Cloudflare Access in front as a second lock, or remove it once the app's own login is live.

## 8. Can everything be done in the frontend only?

**Partly.** You would write no server of your own, but a secure login and approval emails cannot live in browser code alone. Anything in the browser can be changed by the person using it, and an email key placed there can be stolen.

| What | Frontend only? | How |
|---|---|---|
| Pages, charts, project files | Yes, already so | |
| Login and approval status | With a hosted service | Supabase or Firebase keeps users and passwords. Access rules on their side enforce "approved". |
| Approval emails | With a hosted service | A small function on their side sends the mail |
| Calculations and reports | Only after moving them | They are in Python on the backend now. They would have to be rewritten in TypeScript, or run in the browser with Pyodide (not tried). |

**What it would cost:** free static hosting (for example Cloudflare Pages), Supabase free plan and a free email plan come to about the price of the domain. Supabase's free plan allows 50,000 monthly users but pauses a project after a quiet week, and its built-in email is only for testing, so connect your own email service.

**What you would give up:**

- **Your formulas and constants would be downloadable by anyone**, approved or not. A login only hides the screens. The backend keeps them private today.
- The calculations would need rewriting and checking again against the reference reports.

**Recommendation:** keep the backend. About ₹12,400 a year is a small price for keeping the calculations private, and avoids a rewrite.

## 9. Running it afterwards

| Task | Command or action |
|---|---|
| Update to a new version | `git pull`, then `sudo docker compose up -d --build` |
| See errors | `sudo docker compose logs -f` |
| Go back to the old version | `git checkout <previous-commit>`, then rebuild |
| Know when it is down | A free uptime monitor on the address. With Access on, it sees the sign-in page, so it checks that the address answers, not the app itself. |
| Server updates | `sudo apt update && sudo apt upgrade` monthly |

## 10. Suggested order

1. Try it on your friend's server, or on Oracle free, with Cloudflare Access and a few testers.
2. Build the in-app login with admin and mail approval.
3. Move to the paid India server.
4. Remove the Cloudflare Access gate and invite all users.

## Sources

- [Oracle Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm)
- [Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/get-started/) and [Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)
- [Cloudflare Zero Trust plans](https://www.cloudflare.com/plans/sase-zero-trust.md)
- [India VPS price index](https://comparehost.in/india-vps-price-index/) and [India VPS comparison](https://indiagpu.com/vps/)
- [Hetzner pricing after the 2026 increases](https://devshot.co/blog/hetzner-cloud-pricing)
- [Supabase pricing](https://supabase.com/pricing)
- [Resend email limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits)
- [Render free plan limits](https://www.toolpick.dev/reviews/render-review)
- [BigRock .in pricing](https://www.bigrock.in/dotin-domains)
