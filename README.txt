VetGreen v8 - GitHub Pages deploy
v8 changes: Contact section = 5 boxes (desktop 3+2 lines, mobile 2-column compact); no layout flash on load (hero/Bangla text appear fully formed); code.txt loaded lazily.
v8 Admin status panel: every field now comes from the server (auto every 20 s) + "Test all fields" and "Send test email" buttons. REPLACE Code.gs in Apps Script (also run setup() once and press Allow for Gmail permission) and re-deploy (new version) - it is now VG-SHEET-v35.
1. Upload ALL files/folders of this zip to the repo root (index.html, check.html, bn/, assets/, favicon.ico, site.webmanifest, 404.html, .nojekyll). Upload the CONTENTS of the zip, not the zip itself and not an extra parent folder..
2. Settings > Pages > Deploy from branch (main, / root). Custom domain: live.vetgreen.cc.cd
3. IMPORTANT: after upload open https://YOUR-SITE/check.html - every line must show a green tick. A red cross = that file/folder (assets/) was not uploaded. The site JS is now inside index.html, so Admin/footer work even then, but photos need the assets/ folder.
   Apps Script: open your project, replace everything with Code.gs, Save, then Deploy > Manage deployments > Edit > New version > Deploy (same /exec URL).
   After deploying, open Admin > Visitors > "Test IP / ISP lookup" to see which lookup service works. Run setup() once only if you never did (permissions for UrlFetch / Mail).
4. Share links:  English = https://live.vetgreen.cc.cd/   Bangla (with Bangla preview) = https://live.vetgreen.cc.cd/bn/
5. Facebook links: Admin (unlock) > sidebar "Facebook & Links" > paste links > "Save for all devices". Empty = hidden.
After a Facebook share does not show the new preview: use https://developers.facebook.com/tools/debug/ and press "Scrape Again".

Photos: hero.webp and about.webp are in the ROOT (next to index.html), so they upload with the other root files.
