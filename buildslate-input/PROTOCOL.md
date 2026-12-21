# `buildslate-input` Unix Socket Protocol (`v1`)

`buildslate-input` exposes a local, owner-only Unix domain stream socket so the BuildSlateDE launcher, the Guide bar overlay, and any future BuildSlateOS services can receive clean controller actions and coordinate input ownership.

## Connection & Security

- **Default socket path**: `$XDG_RUNTIME_DIR/buildslate-de/input.sock`
  - Fallback when `$XDG_RUNTIME_DIR` is unset: `~/.local/state/buildslate-de/input.sock`
  - Override for testing: `BUILDSLATE_INPUT_SOCKET=/path/to/input.sock`
- **Permissions**: Directory `0700`, socket `0600` (only your logged-in user can connect).
- **Framing**: **NDJSON** — one compact UTF-8 JSON object per newline (`\n`).

---

## Standard Action Names

Every Xbox, PlayStation, 8BitDo (XInput & DInput), Switch Pro, or generic Linux controller is normalized via SDL GameControllerDB + per-controller saved VID:PID mappings (`~/.config/buildslate-de/input-mappings/<vid>_<pid>.json`) into these consistent names:

- **Face buttons**: `confirm` (A / Cross), `back` (B / Circle), `west` (X / Square), `north` (Y / Triangle)
- **D-Pad**: `up`, `down`, `left`, `right`
- **Shoulders & triggers**: `lb`, `rb`, `lt`, `rt`
- **Stick clicks**: `l3`, `r3`
- **System buttons**: `select`, `start`, `guide`, `misc`
- **Back paddles**: `paddle_l4`, `paddle_r4`, `paddle_l5`, `paddle_r5`
- **Analog axes**: `lx`, `ly`, `rx`, `ry` (`-1.0` to `+1.0`), `lt`, `rt` (`0.0` to `1.0`)

---

## Messages Sent by `buildslate-input` (Server -> Client)

### 1. Initial Greeting (`hello`)
Sent immediately when a client connects:
```json
{"type":"hello","version":"0.7.21","protocol_version":1,"owner":"launcher","game_running":false,"grabbed":false,"mouse_active":false,"mouse_mode":"hold","uinput_available":true,"uinput_error":"","mappings_dir":"/home/user/.config/buildslate-de/input-mappings","devices":[...]}
```

### 2. Command Reply (`reply`)
Sent in response to any client command (echoing `id` if provided):
```json
{"type":"reply","id":"req-1","ok":true,"data":{"owner":"guide_bar","grabbed":true,"lease_remaining_s":15.0}}
```
On error:
```json
{"type":"reply","id":"req-1","ok":false,"error":"Invalid owner 'foo'"}
```

### 3. Raw Button Press / Release (`button`)
```json
{"type":"button","device_id":"2dc8:3106:event14","action":"confirm","pressed":true,"source":"evdev","ts":1234.56}
{"type":"button","device_id":"2dc8:3106:event14","action":"confirm","pressed":false,"source":"evdev","held_ms":112,"ts":1234.67}
```
> Note: Guide presses coming from a separate Bluetooth HID Consumer-Control sibling device set `"source": "consumer_control"` and are automatically deduplicated with the parent controller's `BTN_MODE`.

### 4. Short Tap (`tap`)
Emitted on release when a button was held for **less** than its configured `long_press` threshold and was not consumed by a chord or Select-modifier mouse mode:
```json
{"type":"tap","device_id":"2dc8:3106:event14","action":"guide","held_ms":95,"ts":1234.67}
```

### 5. Long Press (`long_press`)
Emitted once the button has been held continuously for its configured `hold_times_ms` duration (defaults: `select=2500ms`, `guide=900ms`, `start=800ms`, `default=600ms`):
```json
{"type":"long_press","device_id":"2dc8:3106:event14","action":"select","held_ms":2501,"ts":1237.10}
```
> **Select-modifier protection**: When `mouse_mode` is `"modifier"` and `select` is used with the Right Stick or click buttons, `buildslate-input` immediately cancels the `select` hold timer so `long_press` for `select` will **not** fire.

### 6. Button Chord (`chord`)
Emitted when all buttons in a configured chord are held simultaneously:
```json
{"type":"chord","device_id":"2dc8:3106:event14","chord":"guide_confirm","buttons":["guide","confirm"],"ts":1238.40}
```

### 7. Analog Axis (`axis`) — Opt-In Subscription
Not sent by default to avoid flooding menu clients. Include `"axis"` in `hello.subscribe` if you want analog stick/trigger updates:
```json
{"type":"axis","device_id":"2dc8:3106:event14","axis":"rx","value":0.7421,"ts":1239.01}
```

### 8. Mouse Mode Changed (`mouse_mode`)
```json
{"type":"mouse_mode","active":true,"mode":"modifier","grabbed":true,"ts":1240.12}
```

### 9. Input Ownership Changed (`owner_changed`)
```json
{"type":"owner_changed","owner":"guide_bar","client_id":2,"game_running":true,"grabbed":true,"lease_remaining_s":15.0,"reason":"claimed:guide_bar","ts":1241.00}
```

### 10. Controller Hotplug (`device_added` / `device_removed`)
Emitted immediately from Linux `udev` netlink events:
```json
{"type":"device_added","device":{"device_id":"045e:0b13:event18","devnode":"/dev/input/event18","name":"Xbox Wireless Controller","vendor":"045e","product":"0b13","role":"gamepad","mapping_source":"sdl:Xbox Series X Wireless Bluetooth","grabbed":false},"ts":1242.00}
{"type":"device_removed","device":{"device_id":"045e:0b13:event18","devnode":"/dev/input/event18","name":"Xbox Wireless Controller","vendor":"045e","product":"0b13","role":"gamepad"},"ts":1255.00}
```

### 11. Fail-Safe Emergency Ungrab (`emergency_ungrab`)
Emitted when the user holds the emergency ungrab chord (`LB + RB + Select + Start` for 1.5s) or a client requests an emergency release:
```json
{"type":"emergency_ungrab","reason":"emergency_chord","owner":"game","grabbed":false,"ts":1260.00}
```

---

## Commands Sent by Clients (Client -> Server)

| Command (`cmd`) | Parameters | Purpose |
| --- | --- | --- |
| `hello` | `client` (str), `subscribe` (list of event names or `["*"]`) | Identify client and choose which events to receive |
| `ping` | *(none)* | Health check |
| `get_state` | *(none)* | Fetch full daemon state, owner, mouse mode, devices, and config |
| `set_owner` | `owner`: `"launcher"` \| `"guide_bar"` \| `"game"`, optional `lease_seconds` (float) | Claim input ownership. Claiming `"guide_bar"` enables fail-safe `EVIOCGRAB` with a 15s renewable lease tied to this socket |
| `renew_owner` | optional `lease_seconds` | Heartbeat to extend an active `"guide_bar"` ownership lease |
| `release_owner` | *(none)* | Release ownership back to `"game"` (if a game is running) or `"launcher"` |
| `set_game_running` | `running` (bool) | Tell the daemon whether a game/app is currently running behind the shell |
| `set_mouse_mode` | optional `mode` (`"hold"` \| `"toggle"` \| `"modifier"`), optional `active` (bool) | Switch activation style or force mouse mode on/off |
| `set_config` | `config` (partial object) | Live-update `hold_times_ms`, `chords`, `cursor_speed`, `deadzone`, grab toggles, and save to `~/.config/buildslate-de/input.json` |
| `reload_mappings` | *(none)* | Reload SDL DB and saved `~/.config/buildslate-de/input-mappings/*.json` files |
| `emergency_ungrab` | *(none)* | Immediately release all `EVIOCGRAB` locks and virtual mouse buttons |
| `self_check` | *(none)* | Run plain-language permission/service/Steam diagnostics |

---

## Typical Guide Bar Flow (Fail-Safe Ownership Example)

1. Guide bar connects to `$XDG_RUNTIME_DIR/buildslate-de/input.sock` and sends:
   ```json
   {"cmd":"hello","id":"1","client":"buildslate-guide-bar","subscribe":["button","tap","long_press","chord","owner_changed"]}
   ```
2. User presses Guide while playing a game -> `buildslate-input` broadcasts `{"type":"tap","action":"guide",...}`.
3. Guide bar opens on screen and claims input ownership with a 15-second lease:
   ```json
   {"cmd":"set_owner","id":"2","owner":"guide_bar","lease_seconds":15}
   ```
   `buildslate-input` grabs the controller (`EVIOCGRAB`) so menu presses do **not** reach the game underneath.
4. Every 5 seconds while open, Guide bar sends `{"cmd":"renew_owner"}`.
5. When the user closes the Guide bar, it sends `{"cmd":"release_owner"}` -> `buildslate-input` immediately releases `EVIOCGRAB` and returns control to the game.
6. If the Guide bar ever crashes or freezes without releasing, either its socket closes or the 15-second lease expires, and `buildslate-input` automatically ungrabs the controller.
