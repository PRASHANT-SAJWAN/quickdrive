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
- **Real impacts.** The car can slide and spin: hard steering, a clipped corner or a PIT-style nudge from another car can turn it round. Hits push both vehicles by their mass (a truck barely moves, a hatchback goes flying).
- **Blocked road?** If wrecked cars pile up so that no car-sized gap is left across the road, the whole pile fades away. Every machine has the same wrecks, so they all clear the same pile.
- **Traffic reacts.** A vehicle you hit is knocked off its lane. It slides, spins and brakes to a stop, stays on the road as an obstacle for a while, and can be hit again.
- **Three collision modes**, picked in the solo menu or by the host in the lobby:
  - **Crash & stop:** touching any vehicle ends your run (rails just bounce you).
  - **Damage** (default): your car has 100 health. Swipes, bumps and rail hits cost health and you keep driving. A hard impact (about 60 km/h closing speed) or running out of health wrecks the car.
  - **Bumper:** hit anything you like. Impacts slow and spin you, but the run never ends.
- **Traffic density:** Light, Normal (default) or Heavy. Heavy is the original spacing; Normal has about 30% fewer cars.
- **Same traffic every run.** Each road is built from a seed, and every vehicle's position is a function of race time alone, so you can learn where the gaps open. Lanes run at fixed speeds: faster on the left, slower on the right, and oncoming lanes come at you.
- **Lane changes.** Traffic signals and moves over into the next lane, often just before you reach it, so you can't read the gaps from lane speeds alone. The indicators blink for about 2 seconds first, and a car slowing into a slower lane shows brake lights. Every change is fixed in advance from the road's seed and drops into a gap that stays free, so traffic never drives through itself and every player sees the same moves.
- **Drifting.** There are two ways in:
  - the **handbrake** (Space, or gamepad B/RB): the rear wheels lock, the tail steps out and the car slows
  - **turn, then gas**: steer hard at speed, lift off (or tap the brake), then get back on the gas

  In a drift you steer the slip angle (full lock is about 45°, counter-steering straightens up or flicks the car the other way) and the car slides round the bend. A DRIFT counter shows the angle and score, and the camera looks where the car is going. Hold a drift for over 0.8 s and you get a short burst of speed when it ends. Lifting off, straightening up or slowing right down ends the drift.
- **Slipstream.** Tuck in behind a car, a van, a truck or another player and the air gets easier: up to 13% more top speed and 60% more pull, strongest right behind a truck, fading out by about 30 m. The boost lingers for a moment after you pull out, so threading through traffic beats cruising an empty lane. A SLIPSTREAM meter shows how much you have.
- **Turns and U-turns.** Roads have sharper bends and switchbacks: a hairpin one way, a short leg back, then a hairpin the other way. You'll need to brake for them. Yellow chevrons mark tight bends, and the road never crosses itself.
- **Road works.** Each road has a few work zones, with warning signs ahead, cones along the edge or the centre line, striped barriers, a flashing arrow board and an END ROAD WORK sign.
- **Birds.** Now and then a bird flies over and leaves a small splat or two on your windscreen. They cover only small patches. Press **V** for washer and wipers: the first sweeps smear it, and a few sweeps clear it.
- **Mini map** (bottom right): heading-up, showing about 380 m around you, with the whole road (so switchbacks show), road works in orange, traffic, wrecked cars, other players and the finish.
- **Random-looking traffic.** Cars come in packs of 2–4, as lone cars and with the odd long gap, and each one sits a little off its lane centre. The lanes next to the rails are busier, and their cars hug the rail, so the edges are no free way through. The strip between the outer lane and the rail is too narrow for a car.
- **Roads:** Sunset Causeway (4 lanes), Neon Interchange (5 lanes at night), Canyon Two-Way (2 + 2 oncoming), Concrete Underpass (3 lanes between retaining walls, under overpasses and through a lit tunnel), Whiteout Pass (3 + 1 oncoming, hills), and a Daily Road generated from the date.
- **Inside the car:**
  - a textured dashboard with live speed and RPM gauges, gear and car health
  - an infotainment screen showing the road, your position and progress, with a music visualiser
  - a steering wheel with gloved hands, a centre console and shifter, vents and door cards
  - a shiny bonnet in your colour
  - a **live rear-view mirror and side mirrors** that show players and traffic behind you
  - **cracks in the windscreen** as you take damage
- **Wind at speed:** streaks rush past the car, wind lines sweep in at the screen edges, the view widens and the car buffets near top speed.
- **Solo:** best times and a ghost of your best run are saved in the browser. The HUD shows how far ahead of or behind your best you are. R restarts instantly.
- **Online:** first across the line wins. If nobody finishes, whoever got furthest wins. Others get 12 seconds after the winner finishes. Points per race are 10, 7, 5, 4, 3, 2 and 1, totalled in the lobby. Player cars collide in real time (the host can turn this off): you can bump, block and PIT each other. The grid is shuffled each race, so you might start in any lane, on the front row or a row behind. When you wreck, you ride in another player's passenger seat (Tab to switch). You can also tick **Ride as passenger** in the lobby to only ride along. Passengers can:
  - **H** honk. The driver hears it from their back seat.
  - **F** flash the headlights. The driver ahead sees the glare in their mirror.
  - **G** hang an arm out of the window and spray washer fluid onto the windscreen of the nearest car behind, within 45 m. That driver's view smears until the wipers clear it, about half per sweep.
- **Sound:** an engine with a six-speed gearbox (shift cuts, turbo blow-off and exhaust crackle when you lift off), tyre squeal when you slide, road and wind roar, stereo pass-by whooshes, traffic horns when you squeeze past, and metal crunch, panel ring and breaking glass on impacts, panned to the side you were hit on.
- **Music** builds through the run: layers come in as you get further down the road and as you go faster.

### Controls

Every key in this table except the arrows, Tab and Esc can be rebound in **Settings → Keys**. Click an action, then press the new key. The bindings are saved in the browser (localStorage).

| Key | Action |
|---|---|
| W, ↑ | Gas |
| Space | Handbrake (drift) |
| S, ↓ | Brake. Keep holding once stopped to reverse (up to 45 km/h); gas brakes you out of reverse |
| A/D, ←/→ | Steer (the wheel recentres when you let go; the car keeps its heading) |
| Gamepad or wheel | Stick or wheel to steer, RT gas, LT brake, B or RB handbrake. For wheel pedals, pick the axes in Settings |
| R | Restart (solo) |
| H | Horn |
| F | Flash headlights |
| G | Washer spray at the car behind (passengers) |
| Tab, ←/→ | Change the car you ride in after a wreck |
| V | Wipers and washer |
| T | Reset car: back on the road, straight, in the lane with the most room, at no more than your current speed. For 2.5 s traffic and players pass through you (others see your car flicker). 3 s cooldown |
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
- **Knocked traffic is one event.** When you hit a vehicle, your browser sends `{ which car, when, where, velocity, spin }`. Every browser then runs the same slide-to-a-stop maths from it, so everyone sees the same wreck without streaming positions.
- **Brake lights:** other players' cars show tail lights that brighten when they brake and turn white when they reverse. This is a flag in the state each player sends.
- **Lane changes are not sent:** like the rest of the traffic, they're computed from the seed on every machine.
- **Player collisions:** each player simulates their own car and sends position, heading, velocity and health about 30 times a second. Every browser checks its own car against the others and only moves its own, so a contact is felt on both sides with no extra messages.
- The host picks the start grid slots at random and sends them with the start signal. The host relays everyone's state and decides when the race ends.
- Invite link: `…/?room=CODE`. A friend can't open your `localhost` link, so host the game somewhere public (for example GitHub Pages) to play over the internet.
- If the host leaves, the room closes. Nothing is stored on any server.

## Files

| File | What it holds |
|---|---|
| `index.html`, `css/game.css` | Page, menus and HUD |
| `js/main.js` | Game loop, menus, solo and online race flow, HUD |
| `js/track.js` | Track definitions, the road's centre line, seeded traffic |
| `js/player.js` | Car physics: free steering, grip and sliding, impulse collisions, the three modes |
| `js/knocks.js` | Traffic that has been hit: slide, spin and stop from a single shared event |
| `js/world.js` | three.js view: themes, road, scenery, instanced traffic, other players' cars (headlight flashes, spray) |
| `js/cockpit.js` | The car's interior: gauges, screen, wheel and hands, mirrors, glass cracks and smear, wipers, passenger arm, wind streaks |
| `js/net.js` | PeerJS rooms, host relay, race start and standings |
| `js/audio.js` | Synthesised engine, wind, impacts, horn and music that builds with speed |
| `js/input.js` | Keyboard (with rebinding saved to localStorage) and gamepad |
| `js/rng.js` | Seeded random numbers |

To add a road, add an entry to `BASE_TRACKS` in `js/track.js`: lane counts and speeds, gaps, curve and hill amounts, top speed, and a theme from `THEMES` in `js/world.js`.
