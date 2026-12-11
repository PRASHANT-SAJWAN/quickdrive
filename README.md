# Gapline

A first-person 3D traffic-weaving racer in the browser. Hold the gas, steer through gaps in traffic, and keep your car in one piece. Play solo time trials against a ghost of your best run, or race up to 12 friends peer to peer.

Plain HTML and JavaScript with no build step and no backend, set up the same way as Foul Play FC: [three.js](https://threejs.org) from a CDN for 3D, and [PeerJS](https://peerjs.com) / WebRTC for online play.

## Run it

- **macOS / Linux:** double-click `start-mac.command`, or run `./start-mac.command`. It serves the game at http://localhost:8090.
- **Windows:** double-click `start-windows.bat`.
- **Anywhere:** any static file server works (`python3 -m http.server`). It also runs on GitHub Pages as is; `.nojekyll` is included.

Opening `index.html` straight from disk (`file://`) won't work, because browsers block ES modules there.

## How it plays

- **Free steering.** You turn the steering wheel (A/D or ←/→, or a gamepad stick) and the car turns at a rate set by speed and grip. Nothing lines you up with a lane, and the road bends under you, so you have to steer through curves. There is no mouse steering.
- **Damage.** Your car has 100 health.
  - Side swipes, light bumps and rail hits push you about and cost health, but you keep driving.
  - A hard impact wrecks the car and ends your run: rear-ending traffic with a big speed difference (about 60 km/h or more), a head-on with an oncoming car, or running out of health.
- **Same traffic every run.** Each road is built from a seed, and every vehicle's position is a function of race time alone, so you can learn where the gaps open. Lanes run at fixed speeds: faster on the left, slower on the right, and oncoming lanes come at you.
- **Roads:** Sunset Causeway (4 lanes), Neon Interchange (5 lanes at night), Canyon Two-Way (2 + 2 oncoming), Whiteout Pass (3 + 1 oncoming, hills), and a Daily Road generated from the date.
- **Inside the car:**
  - a textured dashboard with live speed and RPM gauges, gear and car health
  - an infotainment screen showing the road, your position and progress, with a music visualiser
  - a steering wheel with gloved hands, a centre console and shifter, vents and door cards
  - a shiny bonnet in your colour
  - a **live rear-view mirror and side mirrors** that show players and traffic behind you
  - **cracks in the windscreen** as you take damage
- **Wind at speed:** streaks rush past the car, wind lines sweep in at the screen edges, the view widens and the car buffets near top speed.
- **Solo:** best times and a ghost of your best run are saved in the browser. The HUD shows how far ahead of or behind your best you are. R restarts instantly.
- **Online:** first across the line wins. If nobody finishes, whoever got furthest wins. Others get 12 seconds after the winner finishes. Points per race are 10, 7, 5, 4, 3, 2 and 1, totalled in the lobby. Cars pass through each other, so only traffic and rails can hurt you. When you wreck, you ride in another player's passenger seat (Tab to switch). You can also tick **Ride as passenger** in the lobby to only ride along. Passengers can:
  - **H** honk. The driver hears it from their back seat.
  - **F** flash the headlights. The driver ahead sees the glare in their mirror.
  - **G** hang an arm out of the window and spray washer fluid onto the windscreen of the nearest car behind, within 45 m. That driver's view smears until the wipers clear it, about half per sweep.
- **Music** builds through the run: layers come in as you get further down the road and as you go faster.

### Controls

| Key | Action |
|---|---|
| W, ↑, Space | Gas |
| S, ↓ | Brake |
| A/D, ←/→ | Steer (the wheel recentres when you let go; the car keeps its heading) |
| Gamepad or wheel | Stick or wheel to steer, RT gas, LT brake. For wheel pedals, pick the axes in Settings |
| R | Restart (solo) |
| H | Horn |
| F | Flash headlights |
| G | Washer spray at the car behind (passengers) |
| Tab, ←/→ | Change the car you ride in after a wreck |
| Esc | Pause (solo) or race menu (online) |

## How online play works

```
        ┌──────────── Host's browser ────────────┐
        │  roster, start signal, standings       │
        └───▲──────────────▲──────────────▲──────┘
            │ WebRTC       │ WebRTC       │ WebRTC
        Player 2       Player 3       Player 4
```

- The room code becomes the host's peer ID on the free public PeerJS server (`0.peerjs.com`). That server only introduces browsers to each other. Game traffic then goes directly between browsers.
- **Traffic is never sent.** Every browser builds the road and traffic from the track's seed. The host sends the start time, with a round-trip correction, so all players see the same cars in the same places.
- Each player simulates their own car and sends position, heading, speed and health 20 times a second. The host relays everyone's state and decides when the race ends.
- Invite link: `…/?room=CODE`. A friend can't open your `localhost` link, so host the game somewhere public (for example GitHub Pages) to play over the internet.
- If the host leaves, the room closes. Nothing is stored on any server.

## Files

| File | What it holds |
|---|---|
| `index.html`, `css/game.css` | Page, menus and HUD |
| `js/main.js` | Game loop, menus, solo and online race flow, HUD |
| `js/track.js` | Track definitions, the road's centre line, seeded traffic |
| `js/player.js` | Car physics: free steering, grip, collisions and damage |
| `js/world.js` | three.js view: themes, road, scenery, instanced traffic, other players' cars (headlight flashes, spray) |
| `js/cockpit.js` | The car's interior: gauges, screen, wheel and hands, mirrors, glass cracks and smear, wipers, passenger arm, wind streaks |
| `js/net.js` | PeerJS rooms, host relay, race start and standings |
| `js/audio.js` | Synthesised engine, wind, impacts, horn and music that builds with speed |
| `js/input.js` | Keyboard and gamepad |
| `js/rng.js` | Seeded random numbers |

To add a road, add an entry to `BASE_TRACKS` in `js/track.js`: lane counts and speeds, gaps, curve and hill amounts, top speed, and a theme from `THEMES` in `js/world.js`.
