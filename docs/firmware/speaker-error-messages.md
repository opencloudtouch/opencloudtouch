# Speaker error messages

Every error message a SoundTouch speaker can send to a client such as OCT, with how to trigger it
and where OCT shows it today. Basis: firmware 27.0.6 (SoundTouch 10), the BoseApp protobuf
descriptor, OCT's own captures and the test runs of 2026-12-14 and 2026-12-15.

Evidence levels: **device** (seen on a real speaker), **decompiled** (read in firmware code),
**firmware list** (only the name and number are known), **claim** (community source, not checked).

## One code list, one element

- All codes come from one firmware enum, `SoundTouchInterface.ErrorType` (337 values). The full
  number-to-name table is in the research archive: `.out/soundtouch-usb-diag/rea-boseapp/p2-01d-error-codes.md`.
- Every channel uses the same element:
  `<error value="N" name="NAME" severity="Unknown|Recoverable|Unrecoverable">text</error>`.
  An optional `customError` (title, shortMessage, message, options) exists in the schema; it was
  never seen filled in.
- The same codes arrive in HTTP answers (`<errors deviceID="…">…</errors>`) and over the WebSocket.
  The HTTP status line varies (400, 403, 404 or 500), so a client must read the body.

## A. WebSocket (port 8080, subprotocol `gabbo`)

The SoundTouch 10 sends the root `errorUpdate`. `errorNotification`, `criticalErrorUpdate` and
`<updates><err>` are in the firmware schemas but were never captured.

OCT today: `devices/websocket/parser.py` turns `errorUpdate`, `errorNotification` and
`<updates><err>` into a `SOURCE_ERROR` event (value, name, severity; the text is dropped) and only
logs `criticalErrorUpdate`. The event goes out as the SSE `source_error`
(`devices/api/event_routes.py`) and is kept per device for the diagnosis. The user sees it in
`SourceErrorAlert` on the Devices page (own texts for 0, 1602, 1604, 1608, 1615, 1652 and 3102,
a general text for every other code), as a failed start in the radio search, and as a finding on
the Diagnostics page.

| Code / name | How to trigger it | Evidence | Seen in OCT today |
|---|---|---|---|
| 3101 AUDIO_ERROR_BAD_URL, then 1651 STORED_MUSIC_AP_BAD_URL ("APServer: Bad URL"), then `INVALID_SOURCE` | Play a media server track whose file is gone (server answers 404) | device (2026-12-14) | general text (the last code, 1651, decides) |
| 1649 STORED_MUSIC_RECOVERABLE_PLAYBACK_FAILURE, then 3102 AUDIO_ERROR_DECODER | Play a broken (truncated) MP3 | device | "unsupported content" (3102) |
| 3102 AUDIO_ERROR_DECODER, then 1652 STORED_MUSIC_AP_DECODER | Play a format the speaker cannot decode (e.g. hi-res FLAC) | device | "unsupported content" |
| 1654 STORED_MUSIC_AP_TIMEOUT, then 3103 AUDIO_ERROR_TIMEOUT | Media server accepts the request but sends no data for 20 s | device | general text |
| 1604 STORED_MUSIC_RENDERER_BAD_FORMAT ("Track format is not supported") | Native folder press where the first child is not audio (cover, video) | device (native folder tests, research archive) | "unsupported content" |
| 1615 STORED_MUSIC_EMPTY_CONTAINER | Native folder press where the first child is a folder (artist or genre folders) | device log only; frame not captured | "sub folders" hint |
| no error, only `STOP_STATE` and `INVALID_SOURCE` | Stop the media server while a track plays: four retries 5 s apart, then stop | device | **nothing**: looks like the end of a queue |
| `INVALID_SOURCE` in `nowPlayingUpdated` (not a code) | Press a preset whose source or server is gone; invalid `/select` | device (2026-12-05) | "source not available" (OCT uses code 0) |
| 1036 UNABLE_TO_PROCESS | Claimed: login loss, select racing a standby wake, group teardown | claim | general text |
| 1650, 1653 (underrun), 1655 (bad playlist), 3100, 3104 (bad playlist) | Guess: stream stalls part-way; broken M3U/PLS radio address | firmware list | general text |
| `criticalErrorUpdate` (type, description) | unknown; `/criticalError` is private | firmware schema | nowhere (logged only) |
| 2015 WEBSOCKET_API_NOT_REGISTERED | Send an unknown operation or a non-XML frame on 8080 | device + decompiled | nowhere (OCT sends no WebSocket requests) |
| 2016 WEBSOCKET_HANDLER_NOT_READY | A request in the first seconds after boot | decompiled | nowhere |
| 2017 WEBSOCKET_WRONG_SCOPE | WebSocket read of a private operation | device | nowhere |
| 2009 WEBSOCKET_SERVER_OVERFLOW ("Too many websocket clients"), 2010, 2011 | Too many clients on 8080; 2011 only internal at boot | firmware list; 2011 device log | nowhere |

## B. HTTP answers of the port 8090 API

| Code / name | Endpoint and status | How to trigger it | Evidence | Seen in OCT today |
|---|---|---|---|---|
| 1019 CLIENT_XML_ERROR | 500 `POST /volume` with a non-XML body; 400 `POST /info`; 400 `GET /introspect` | Bad or missing body, wrong method | device | as a failed start (502 `PLAY_FAILED`) where it hits `/select`; otherwise general |
| 1005 UNKNOWN_SOURCE_ERROR | 500 `/select` | Select a source the speaker has no account for | device | failed start, or "speaker not set up" if its margeURL points elsewhere |
| 1048 INVALID_PARAMETER_VALUE | 500 `/storePreset` | Store AUX as a preset | device | general preset error |
| 1037 DEVICE_UNABLE_TO_RESPOND_NOT_READY | 500 `GET /bluetoothInfo`; any request just after boot | Read Bluetooth info while Bluetooth is not ready | device | nowhere / general |
| 1502 HTTP_METHOD_NOT_ALLOWED | 403 `GET /criticalError`, `/pdo` | Private operation or wrong method | device | nowhere |
| 1503 HTTP_NOT_FOUND | 404 `GET /nameSource` | GET on a POST-only operation | device | nowhere |
| 1602 (OCT fixture: STORED_MUSIC_BROWSE_FAILED; firmware list: STORED_MUSIC_CONTROLLER_ACTION_FAILED) | 500 `/navigate` | Short browse failure of the media server | device | retried once; media server shown as unavailable |
| 1608 STORED_MUSIC_SERVER_NOT_FOUND | 500 `/navigate`, also on a press | Media server off; two servers on one address | device | retried once; "not available" |
| 1047 SOURCE_ALREADY_REMOVED | `/removeMusicServiceAccount` | Remove a media server twice | device | treated as success |
| 1022 MARGE_SET_CRED_FAILED | `/setMusicServiceAccount` | Account write rejected | firmware list + OCT fixture | general registration error |
| 1024 SOURCE_ALREADY_EXISTS | `/setMusicServiceAccount` | Register a server twice | claim | general |
| 5510 GROUP_ALREADY_EXISTS_ERROR | `/addGroup` | Create a stereo pair that exists | device | treated as "already there" |
| 5550 GROUP_NO_GROUP_TO_REMOVE_ERROR | `/removeGroup` | Remove a pair that does not exist | firmware list | treated as done |
| 5580 and other GROUP_* | group endpoints | Pairing while the Marge server refuses or does not answer | firmware list | stereo pair error message |
| 3000-3003 multiroom errors | zone calls, `/select` on a zone member | Guess: zone command to a non-master | firmware list | general |
| HTML 404 "Object Not Found" | any unknown path | Operation the model does not have | device | general |
| no answer | `trackInfo` in standby, `addStereoPair` and others | as listed | device | "device unreachable" |

## C. Codes known only from the list

General 1000-1051, Marge 1200-1202, music services 1300-1323, media server 1600-1691, local music
4200-4204, BMX 4500-4508, Spotify 3401-3404, Amazon 4100-4107, software update 4000-4008, network
analysis 5000-5130 and the Pandora, Deezer, iHeart, QQMusic and SiriusXM ranges. No trigger is
known; OCT would show the general text.

## Open questions

1. Is 1615 sent as a WebSocket frame, or only logged?
2. Triggers and frames of 1650, 1653, 1655, 3100 and 3104.
3. When are `errorNotification`, `criticalErrorUpdate` and `<updates><err>` sent?
4. Does a lost media server ever give 4201 or 1041? It did not in the one measurement.
5. When exactly does 1036 come?
6. Real triggers of 3000-3003, 1013 and 1045.
7. Which HTTP status goes with which code?
8. The name of 1602 in a live capture.
