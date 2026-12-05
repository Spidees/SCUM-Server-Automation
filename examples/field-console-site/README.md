# Field Console example site

A small static website that shows your SCUM server on your own hosting: the server status, who is online, one leaderboard and the kill feed. It reads the Field Console API of your SCUM Server Automation manager with a read-only key, and it takes the menu and the colours of your Field Console site, so both look like one site.

There is no build step. Five plain files, any web hosting.

## Set it up in five minutes

1. **Create a key.** In the admin panel open **Settings**, **Web & players**, **Field Console API**. Give the key a name, for example "My website".
2. **Allow your website.** Under **Websites allowed to read it from a browser**, add the address the site will live on, for example `https://scum.example.com`. Only the scheme, the host and the port count.
3. **Copy the key.** Press **Create key**. The key is shown once, so copy it now. If you lose it, revoke it and create a new one.
4. **Fill in `config.js`.** Put your manager's address in `server` (the same address your Field Console opens on) and paste the key in `key`.
5. **Upload the folder.** Copy all five files to your hosting. Open the page. That is all.

To try it on your own computer first, add `http://localhost:8000` as an allowed website, then run `python -m http.server 8000` in this folder and open that address.

## The menu and the colours

The page reads your Field Console site as you last published it in the site builder:

- **Menu:** the main menu and the footer menu, in the same order and with the same groups and buttons. A page link opens that page on your Field Console. If you have not built a menu, the page lists the pages shown in your Field Console's navigation, in their order.
- **Colours:** the accent, background, panel and text colours, and the extra colours of your theme, become the variables in `style.css`.

A draft you have not published yet is not shown. Set `menu: false` in `config.js` to keep your own colours and show no menu.

## Make it yours

- **Colours and font:** change the variables at the top of `style.css`. With the menu on, your Field Console's colours replace them.
- **Where menu links go:** set `site` to the address your Field Console opens on, if it is not the same as `server`.
- **Title:** set `title` in `config.js`, or leave it empty to use your server's own name.
- **Leaderboard:** set `board` to a category key such as `kills`. Empty shows the first board your Field Console shows.
- **Language of item and weapon names and of the menu:** set `lang`, for example `de` or `cs`.
- **How often it refreshes:** `refreshSeconds`. The page asks only for kills newer than the last one it has.

## Good to know

- The key can only read. It changes nothing on your server.
- The site shows only what your Field Console shows to guests. A tab you have hidden from guests stays hidden here too.
- Anyone who opens your site can see the key in `config.js`. That is fine for a read-only key limited to your website. If it ever leaks, revoke it in the panel and create a new one.
- If the page says `origin_not_allowed`, the website address is missing from the key's list. If it says `key_invalid` or `key_revoked`, paste a fresh key.
- If your manager allows admin access only from listed IP addresses, the API follows the same list. Your visitors' browsers would then be refused.

The full API reference is in the scumsa.com docs, under **Developers**, **Field Console API**.
