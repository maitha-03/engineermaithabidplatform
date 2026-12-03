# ENGINEER MAITHA JOB BID PLATFORM

Every hour, this platform collects **fully remote** engineering jobs in the **United States and Canada**. It keeps only jobs whose **Apply button goes straight to the company's own application page** (Greenhouse, Lever, Ashby, Workday, iCIMS, JobDiva, SmartRecruiters and so on). LinkedIn Easy Apply jobs are never included.

Open it at **http://localhost:4000**.

## What it does

| | |
|---|---|
| **Schedule** | The first run of each day covers everything posted in the past 24 hours. After that it runs every hour at :00 US Eastern Time, picking up only what's new. |
| **Job titles** | Only titles that contain one of your keywords (Full Stack, Front End, Java, .NET, React, Python, Software Engineer, Data Engineer, ML, AI, DevOps, Platform Engineer, …). The full list is in `server/settings.js` → `TITLE_KEYWORDS`. |
| **Location** | Fully remote only. Anything marked hybrid or on-site is dropped. US and Canada only. |
| **Links** | Only company or ATS application pages. A job whose only link is a job-board page or LinkedIn is dropped. |
| **Expiry** | Jobs disappear 48 hours after they were fetched. Anything you saved or applied to stays in Application History. |
| **Times** | Shown in US Eastern Time (ET). |

## Sources

| Source | How | Needs |
|---|---|---|
| **Company boards** | Reads companies' own job boards directly (Greenhouse, Lever, Ashby, SmartRecruiters APIs). It started with the companies from your example links plus well-known remote employers. **It grows automatically**: every company-board link found on another source adds that company. | Nothing |
| **LinkedIn** | Remote searches (US and Canada) for 20 broad keywords. Each job is then checked: Easy Apply jobs are dropped, and the company link is read through your signed-in LinkedIn. | LinkedIn connected (Accounts panel) |
| **Jobright** | Your Jobright recommendations, read through your signed-in Jobright. Jobs whose link is a LinkedIn posting go through the LinkedIn check to get the company link. | Jobright connected |
| **Jobicy, Jobspresso** | Public remote-job feeds. The company apply link is read from each job page. | Nothing |

**Platforms that couldn't be used** (tested November 2026):
- **Remotive, Working Nomads, RemoteOK:** their free feeds only list jobs 24 hours or more after posting.
- **Himalayas:** shows a human-verification check, even to a real browser.
- **We Work Remotely:** job pages don't reveal the company link.
- **Hiring Cafe:** its search API stopped accepting requests after the move to hiringcafe.com.
- **Indeed, Wellfound, Dynamite Jobs, startup.jobs, Truly Remote, remote.io, WorksHub, React Jobs, Dragonfly:** no public feed, plus active bot blocking.
- **justjoin.it:** Poland-based jobs.

Job Harbor stays available if you give it a JSON search URL (`JOBHARBOR_API_URL` in `.env`).

## Accounts (sign in once, admin only)

- **Signing in:** in the sidebar under **Accounts**, click **Connect** and sign in with Google in the Chrome window that opens. The window closes on its own once the sign-in is confirmed.
- **Staying signed in:** the sign-in is saved in the platform's own Chrome profile (`data/browser-profile`). Every later fetch reuses it in an invisible (headless) browser, so nothing pops up and you never sign in again. There's no Disconnect.
- **Admin password:** connecting accounts requires the admin password.
  1. On first start the server creates a **one-time setup code** in `data/ADMIN-SETUP-CODE.txt`. Only someone with access to this computer can read it.
  2. Use the code once (Accounts → **Set admin password**) to choose the admin password. The code is then deleted and never works again.
  3. From then on, only someone who knows the current admin password can change it (Accounts → **Change password**).

## Running in the background

`install-autostart.bat` (already run on this PC) starts the platform hidden whenever you log in to Windows. Fetching keeps going while the website isn't open. If the computer was off, the platform catches up on start (up to the past 24 hours). To stop it starting automatically, run `uninstall-autostart.bat`.

The computer must be on for fetching to happen. To fetch around the clock with the PC off, host it on an always-on machine or cloud server.

Other ways to run it:
- **Visible window:** `start.bat`
- **Terminal:** `npm start`
- **Log:** `data/server.log`

## Files

```
server/
  index.js              API + website
  fetcher.js            fetch runs, criteria, de-duplication, 48h expiry
  scheduler.js          hourly schedule (US Eastern) + catch-up on start
  linkedin-resolver.js  background check: Easy Apply vs company link
  browser.js            the platform's own Chrome (sign-in once, headless fetching)
  admin.js              admin password + one-time setup code
  settings.js           title keywords, search keywords, criteria
  sources/              careers (company boards), linkedin, jobright, aggregators, jobharbor
public/                 the website (index.html, styles.css, app.js)
data/                   database, browser profile, log (private, not shared)
```
