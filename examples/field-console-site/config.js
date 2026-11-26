// Your server and your key. This is the only file you need to edit.
window.FIELD_CONSOLE = {
  // The address of your manager's web server, the same one your Field Console opens on.
  // No slash at the end.
  server: 'https://your-server.example:8080',

  // A key from the admin panel: Settings, Web & players, Field Console API, Create key.
  // Add this website's address under "Websites allowed to read it from a browser",
  // or the browser is refused.
  key: 'PASTE-YOUR-KEY-HERE',

  // The title at the top of the page. Leave it empty to use your server's own name.
  title: '',

  // The leaderboard to show, by its category key (for example 'kills', 'fame' or 'playtime').
  // Leave it empty to show the first board your Field Console shows.
  board: '',

  // The language item and weapon names are shown in: en, de, cs, fr, ...
  lang: 'en',

  // How many kill feed rows to keep on the page.
  killRows: 15,

  // How often the page asks for new data, in seconds. 30 is plenty for most sites.
  refreshSeconds: 30,
};
