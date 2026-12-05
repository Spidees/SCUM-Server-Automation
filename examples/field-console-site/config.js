// Your server and your key: the only file you need to edit. README.md says where each value comes from.
window.FIELD_CONSOLE = {
  // Your manager's web server, the address your Field Console opens on, with no slash at the end.
  server: 'https://your-server.example:8080',
  // A key from Settings, Web & players, Field Console API, with this website's address on its list.
  key: 'PASTE-YOUR-KEY-HERE',
  // Optional: the page title (empty: your server's name) and a leaderboard key such as 'kills' (empty: the first board).
  title: '',
  board: '',
  // Your Field Console's address for the menu's links (empty: the same as server).
  site: '',
  // true: show your site's menus and use its colours. false: keep the colours in style.css and show no menu.
  menu: true,
  // The language of item and weapon names and of the menu (en, de, cs, fr, ...), kill feed rows kept, seconds
  // between refreshes.
  lang: 'en',
  killRows: 15,
  refreshSeconds: 30,
};
