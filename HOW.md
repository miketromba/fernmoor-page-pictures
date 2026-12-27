# How the page pictures work

GitHub takes a picture of the six pages every day at 14:00 UTC and after each release, and keeps them in this repository, in folders named by date. The small server doesn't take pictures. It checks each day that GitHub did, tells your phone if not, and holds a second copy of everything.

Each set holds, for each page: the picture with a strip on top (address, day, time), the words as text, and the page's HTML. A set is never changed later. `example/` holds one, taken by hand while this was being made.

## 1. Putting it up

### GitHub (10 minutes)

You need `git`, and a GitHub account that belongs to a person, not an organisation, so that notices reach somebody.

1. On github.com press **+**, **New repository**. Name: `page-pictures`. Choose **Public**. Add no README, licence or .gitignore. Press **Create repository**.

   It must be public: that is what makes it free without a limit, lets you show a day by sending a link, and lets the server look without a password. The six pages are public already.

2. In a terminal, in this folder, with your own GitHub name in place of `YOUR-NAME`:

   ```
   git init -b main
   git add -A
   git commit -m "Start"
   git remote add origin https://github.com/YOUR-NAME/page-pictures.git
   git push -u origin main
   ```

   If the push is refused over `workflow` scope, your saved sign-in is too narrow: run `gh auth login -s workflow`, then push again.

3. In the repository: **Settings, Rules, Rulesets, New ruleset, New branch ruleset**. Name it `keep`, set **Enforcement status** to **Active**, under **Target branches** add **Include default branch**, leave **Restrict deletions** and **Block force pushes** ticked and everything else unticked. Press **Create**. Now nobody can quietly rewrite what was kept.

4. Try it: **Actions, Keep the pages, Run workflow**. Leave Why on `release`, write `first set` as the name, press **Run workflow**. In about three minutes the run is green and the front page of the repository shows a row with six cells. Open one.

   If it is past 13:30 UTC, run it once more with Why on `daily` (after 14:00), so that today counts.

5. On github.com, **Settings** of your account, **Notifications**: see that **Participating, @mentions and custom** has **Email** on.

The daily run needs nothing more. It starts by itself the next day.

### The server (5 minutes)

1. On your phone install the free app **ntfy** (iPhone or Android), press **+**, and subscribe to a topic name you make up. Make it long and odd, such as `rota-pages-7f3k2q9x`: whoever knows the name can read the messages.

2. On the server:

   ```
   git clone --depth 1 https://github.com/YOUR-NAME/page-pictures.git
   mkdir -p ~/pages-watch
   cp page-pictures/server/* ~/pages-watch/
   rm -rf page-pictures
   cd ~/pages-watch
   cp settings.env.example settings.env
   nano settings.env
   ```

   In `settings.env` put your repository (`YOUR-NAME/page-pictures`) and your topic. Then:

   ```
   docker compose -f compose.yml up -d
   docker exec pages-watch sh /watch.sh test
   docker exec pages-watch sh /watch.sh copy
   ```

   The second command makes your phone ring with "Page pictures: a test". The third says "The copy is up to date". It starts again by itself after a reboot, and may use up to 256 MB of memory.

## 2. After a release

Wait until the release is live. Then one of these:

- **The button** (works from a phone): **Actions, Keep the pages, Run workflow**, Why: `release`, write the release's name, **Run workflow**.
- **One command**, at the end of your deploy script, where `gh` is signed in:

  ```
  gh workflow run keep.yml -R YOUR-NAME/page-pictures -f kind=release -f label="v1.4"
  ```

- **By itself**, if your website's code is on GitHub and its host reports deploys there (Railway does when the service is connected to the repository):
  1. On github.com: your account's **Settings, Developer settings, Personal access tokens, Fine-grained tokens, Generate new token**. Only the repository `page-pictures`; permission **Actions: Read and write**. Note the day it ends.
  2. In the website's repository: **Settings, Secrets and variables, Actions**. A **secret** `PICTURES_TOKEN` with that token, and a **variable** `PICTURES_REPO` with `YOUR-NAME/page-pictures`.
  3. Copy `for-the-website-repo/after-release.yml` into the website's repository as `.github/workflows/after-release.yml`, on its main branch.
  4. After your next release, look for a new row on the front page here. If none came, your host doesn't report deploys: use the button.

A release set is extra. It never stands in for the daily one.

## 3. What did a page say on a day?

- **Find it:** on the front page press the month, find the day's row, press the page's cell. "new words" marks a day the text changed, "same" a day it didn't, "new look" the same words in a changed picture, "first" the first picture of that page, "⚠️ look" a picture with a problem, written in red on the picture.
- **When did it change?** [CHANGES.md](CHANGES.md) lists every change of words, with the lines that went and the lines that came.
- **Between two sets** nobody knows. If the 14:00 pictures of the 3rd and the 4th differ and there was no release set, the change came somewhere between them.

**Show it to somebody outside.** Send the link of the day's folder (press the day in the first column). They need no account. They see the pictures, the words and the times. Or download the one picture and send that: its strip carries the address, the day and the time.

**If they doubt the date**, three things don't rest on your word:

- the folder links to the run on GitHub's own machines. GitHub deletes a run's log after 90 days, but the commit stays;
- `SHA256SUMS` holds a fingerprint of each file, and `SHA256SUMS.tsr` is DigiCert's signature, with the time, over that list. Anyone can check both on Linux. Download the repository (**Code, Download ZIP**), open the day's folder in a terminal, and run:

  ```
  sha256sum -c SHA256SUMS
  openssl ts -verify -data SHA256SUMS -in SHA256SUMS.tsr -CAfile /etc/ssl/certs/ca-certificates.crt
  openssl ts -reply -in SHA256SUMS.tsr -text | grep "Time stamp"
  ```

- the server's copy refuses a rewritten history. To open that copy: `sudo git clone ~/pages-watch/copy/pictures.git pictures`.

This shows the files existed at that time and haven't changed since. It is good evidence, not a notary's deed. For a court case, ask a lawyer.

**What the picture is:** the page in Chromium on Linux, 1280 pixels wide, for a visitor who isn't signed in. The letters can look a little different from your own computer. If a cookie question or a pop-up lay over the page, it was closed (by "No" where there was one), the strip says so, and the page with the box on it is kept beside it.

## 4. When something goes wrong

| What you get | What it means | What to do |
|---|---|---|
| GitHub emails you an issue, "Pictures of our pages: something went wrong" | A page was down, empty, an error page, half loaded, or the run broke. Each page was tried 4 times over about 7 minutes. The issue names the page. | Look at the page. If it was down, mend it. The day is tried again at about 14:23, 15:11 and 17:37 UTC, only for the pages still missing, and the issue closes by itself. |
| The same, but the page is right | You changed its title, or cut its words by more than half | For a new title, change `titleMustSay` in `pages.json` (press the pencil on GitHub). For cut words do nothing: the next try takes it as the new normal. |
| Your phone: "… is missing" (15:45 or 19:30 UTC) | GitHub has no whole set for today, for whatever reason | **Actions, Keep the pages, Run workflow**, Why: `daily`, before midnight UTC. If the workflow shows as disabled, press **Enable workflow** first. |
| Your phone: "can't look" | The server can't read the repository | Is GitHub down? Was the repository renamed or made private? Put the right name in `settings.env`, then `docker compose -f compose.yml up -d`. |
| Your phone: "no second copy" | Network trouble, a full disk, or somebody rewrote the history | `docker exec pages-watch sh /watch.sh copy` shows the reason. "Non-fast-forward" or "rejected" means the history was rewritten: the server's copy is the true one. |
| **No message on Monday** at 09:00 UTC ("7 of the last 7 days kept") | The server's watch has stopped | `docker ps`, then `docker compose -f compose.yml up -d` in `~/pages-watch`. |

A page with a problem is still kept, with the problem written on it: that too is what the page said. A day missed altogether can't be made up afterwards.

If pictures were taken but could not be saved, they wait in the run's page under **Artifacts** for 90 days.

## 5. Cost and care

**Cost: $0 a month.** GitHub Actions is free for public repositories, ntfy and DigiCert's time signature are free without an account, and the server is one you have.

**Care:**

- **Each Monday:** see that the message came.
- **When a page is added, moved or dropped:** change `pages.json`. The next set follows it, and what was kept stays.
- **Once a year:** renew the token of part 2, if you used that way. If it ends, only the automatic release sets stop, and the website's repository emails you about the failed run.
- **Once a year, if you like:** raise the Playwright version, the same number in `package.json` and in `keep.yml` (`IMAGE`), then run `npm install` in a copy of the repository, commit and push. Nothing forces you to. Every page will be marked "new look" once.
- **Space:** about 0.6 MB a set, so some 220 MB a year. GitHub asks that a repository stay under 1 GB: that is four years or so. Then start a second repository the same way and leave this one as it is.

**When it runs:** GitHub often starts timed runs late. So the first is asked for at 13:41 and waits for 14:00. If GitHub is more than 19 minutes late the pictures are that much later, and the strip shows the true time.

**Tried so far:** the pictures, the saving, the lists, the signed time and the server's watch were tried on a Mac, on the real pages and on a pretend site with faults. The run on GitHub itself and the Linux browser were not: step 4 of part 1 is their first try.
