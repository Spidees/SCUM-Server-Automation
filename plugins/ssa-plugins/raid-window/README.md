# Raid Window

Stops defenders ending a raid by **logging out**. While a base is taking **real raid damage**, the
plugin keeps **pushing the start of that base's offline protection later**, so it cannot switch on in
the middle of the raid. It works with **offline** and **flag-specific** raid protection and **changes
no server setting**. Only the base under attack is touched, its **protection length stays what it
was**, and the pushing stops once the base has been **quiet for a while**.

## How it works
- **Raid damage comes from the game itself**, through the SSA Bridge. Decay, upgrades and an admin
  clearing a build are left out, so a hit means a player hitting the base.
- **It does not look for players near the base.** Damage is what counts, so it keeps working after the
  defenders have logged off, which is when it matters.
- **A push sets protection to start later** by the time you choose, and it is **repeated** while the
  raid goes on.
- **Offline raid protection**: the game arms a base's protection when its last owner or squadmate
  logs out, to start after your server's start delay. The plugin **moves that start later and never
  earlier**, never touches protection that is **already running**, and never touches a base whose
  protection is **not armed** because a defender is still online. The length is left alone.
- **Flag-specific raid protection**: the push sets the flag's protection window, and the length
  written back is the one that base already had.
- **The plugin reads which mode your server runs** before it writes anything. If it cannot tell, or
  the server runs global protection or none, **nothing is pushed** and the tab says why.
- **A raid ends only after real quiet**: no damage for as long as you set. A bridge that stops
  answering never ends a raid early.
- **Every push is checked.** The bridge reads the base's protection before and after, so each push
  shows as *Pushed*, *No change*, *Already later*, *Already protected*, *Sent* (not confirmed),
  *Skipped* (no protection length to keep) or *Refused*.
- **Base attack alerts can keep a raid going, never start one.** Only an alert about a base being
  damaged counts, matched to the base by where the damage landed. A stolen car or a picked lock does
  not.

## Requirements
- The **SSA Bridge** plugin.
- Two bridge modules. The **Bridge** box on the plugin's tab names them and turns them on after you
  confirm:
  - **Raid detection**: *Detect raids as they happen*.
  - **Raid protection control**: *Read and change raid protection*, plus *Postpone offline
    protection* on offline raid protection or *Set a flag's protection window* on flag-specific raid
    protection. A changed protection window cannot be undone, which is why you confirm it yourself.
- **Offline or flag-specific raid protection switched on in your server settings.** Without it there
  is nothing to push. Postponing offline protection needs an SSA Bridge that has *Postpone offline
  protection*; an older one is named on the tab.
- Manager **7.0.3+**.

## Configuration
Everything is configured from the plugin's **admin tab** (⏳ Raid Window):

- **Raids**: every base under raid now, its last hit, the last result for each flag, and
  **Stop pushing** and **Never touch** buttons. **What happens next** says when the plugin looks
  again, when each flag is pushed next and when each raid ends if it stays quiet. Raids that ended
  in the last week are listed too, and one an admin stopped can be **pushed again** while it goes on.
- **Protection**, every rule with its own control:
  - **What counts as a raid**: **Hits needed to count as a raid** (default 3), **A destroyed
    building part counts as a raid** (on), **Base attack alerts keep a raid going** (on) and
    **Accept raids declared by other tools** (off).
  - **How protection is held back**: **Push protection back by** (default 60 minutes), **Every hit
    restarts the countdown** (off), **Repeat the push every** (default 10 minutes), **A raid is
    over after no damage for** (default 60 minutes) and **Most pushes for one raid** (default 24).
    With **Every hit restarts the countdown** on, protection starts that long after the **last**
    hit, so a raided base behaves as if its owners had only just logged off.
  - **Flag-specific protection**: **Protection length**, asking the running game for a length,
    and the cooldown skip.
  - **Never touch**: the bases and flags the plugin leaves alone, as searchable lists with names
    from the save, a tick per row and **Remove ticked**.
- **Activity**: every raid seen or ended, every push and every refusal with its reason, as a table
  you can search and filter, in your own time zone.
- **Settings**: **Look for raid damage every**, the **Bridge** box and **Check a flag**.

The main switch, **Keep raids going when defenders log out**, is the first row of the plugin's page
in the panel, above the screens.

## Good to know
- **Nothing is put back when a raid ends.** The last push already set when protection starts.
- **It sends no message to players.** It only moves when offline protection starts, and only on a
  base under raid.
- **It counts lengths of time, not the clock**, so midnight or a daylight saving change never
  shortens or ends a raid. The tab shows times in your own time zone.
- **No change is normal while someone from the base is online.** The game keeps offline protection off
  while an owner or squadmate is connected, so the push that matters is the one after they log out.
  That is why it repeats, and on offline protection a base in that state is checked again **every
  minute**, so protection cannot switch on between two pushes unless your server's start delay is
  under about a minute. On offline protection these pushes do not count towards **Most pushes for one
  raid**.
- **It reads before it pushes.** On offline protection each check first reads the base's protection.
  A base that holds none right now, whose protection already ended or already starts later than the
  push would set, is left alone, so no change is sent to the game that the game would ignore.
- **On offline protection a push is live only.** The game's save keeps the start it wrote itself, so
  after a server restart protection starts when the game had set it, which ends a raid anyway.
- **Everything can be set with the server stopped.** While the server stops, starts or restarts the
  save cannot be read, and the tab says so; a raid already being pushed is not ended by that.
- **Nothing happens while nobody is online**, because nobody can raid. It starts again as soon as
  someone connects.
- **Keep the repeat shorter than the push**, or protection can switch on between two pushes. The tab
  warns you.
- **Protection longer than 25 hours** is refused by the bridge's *Refuse Delay or Duration above*
  setting on the Raid protection control card. Raise it there if your bases need more.
- **A protection length over a week is never pushed**, because writing a shorter one would take
  protection away. Set a fixed **Protection length** to push it anyway.
- **The cooldown skip is off by default.** It is the game's paid skip and may charge whoever is online.
  It also needs *Reset a flag's change cooldown* on the Raid protection control card, which you turn
  on by hand.
- **A base with no flag is left alone**, and its row says so.

---

*Part of [SCUM Server Automation](https://scumsa.com) — the all-in-one SCUM dedicated server manager. Get the manager, browse every plugin and read the docs at [scumsa.com](https://scumsa.com).*
