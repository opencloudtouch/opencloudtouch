# Marge calls observed from SoundTouch speakers (firmware 27.0.6)

What a speaker (SoundTouch 10 and 20) sends to the OpenCloudTouch server when `margeServerUrl`, `bmxRegistryUrl`, `statsServerUrl` and
`swUpdateUrl` point at it, and how OCT answers. Observed with `tcpdump` and `logread` on real speakers; response shapes follow what the
speakers accept. Bodies below are shortened.

## Boot (every route answered 200)

| Request | OCT answer |
|---------|------------|
| `POST /v1/scmudc/{device}` | 200 (stats, ignored) |
| `POST /streaming/support/power_on` | 200 |
| `GET /bmx/registry/v1/services` | BMX service registry JSON |
| `GET /` | 200 (web UI, probably a connectivity probe) |
| `GET /streaming/sourceproviders` | `<sourceProviders>` |
| `GET /streaming/account/{account}/full` | `<account id>` with `devices/device(presets, recents)`, `sources`, `providerSettings` |
| `GET /streaming/account/{account}/provider_settings` | static `<providerSettings>` (ELIGIBLE_FOR_TRIAL=false, STREAMING_QUALITY=2) |

After a successful boot sync the speaker does not poll periodically; it calls OCT again on events (playback, preset store, group change).
The speaker rejects an `/full` answer whose root element is not `<account>` ("account expected, but XML was ...") and then fails group creation (error 5580).

## Statistics and their blacklist

The speaker sends its usage statistics to `statsServerUrl`. With the redirect that is OCT, which answers 200 and discards them; nothing
goes to Bose on this way. The blacklist names fields the speaker must leave out of them. It does not block devices.

| | |
|---|---|
| Request | `GET /v1/blacklist/{device}` with `Authorization`, `If-None-Match` (`21` if no `ETag` is known) and `Accept: text/xml` |
| When | once after a boot and again when the account changes; never without an account token |
| 200 | `<blacklist><items><item>path.to.field</item></items></blacklist>` replaces the stored list. Without `<items>` the answer is rejected |
| 304 | the list stays |
| 404 (Not Found), 405 (Method Not Allowed), 5xx, no connection | one common branch: failure logged, the stored list stays; the speaker asks again at the next trigger |

OCT has no such route and answers 404. The only record of the Bose server (another project, 2026-03-28) shows 405, twice; two other
projects expect 404 without naming a source. The record could not be verified further and the server is gone. For the speaker both codes
mean the same. An empty list would only delete a list stored earlier, so OCT does not serve one.

Evidence: static analysis of BoseApp 27.0.6 (0x19198c, 0x192520, 0x196078). In two boot logs of a SoundTouch 10 the request failed
because the network was not up yet. A request that reached OCT has not been seen.

## Token for the music service sign-in

`GET /streaming/device/{device}/streaming_token` asks for the token of the sign-in server for music services. OCT answers 200 with an
empty body and `Authorization: opencloudtouch`.

- Header name: exactly `Authorization` (compared case-sensitively). The body is ignored.
- Value: any printable text. The speaker neither checks its form nor adds `Bearer`; it stores the value and sends it back as
  `Authorization` when it refreshes a Spotify or Amazon login at `/oauth/device/...`. Radio and media servers do not use it.
- The speaker writes the value to its log, so it must not be a secret.
- The form Bose used is unknown. One project describes letters, digits, `+` and `/`, others send made-up values.
- OCT does not serve `/oauth/...`, so a linked Spotify or Amazon account still cannot refresh its login.

Evidence: static analysis of BoseApp, STSCertified and libSTSClient 27.0.6. The fixed value has not been checked on a speaker yet.

## Playback

- Orion/local radio: `GET /core02/svc-bmx-adapter-orion/prod/orion/station?data=...`, `GET /bmx/orion/now-playing`, `POST /bmx/orion/reporting`.
- TuneIn: `GET /bmx/tunein/v1/playback/station/{id}`, `POST /bmx/tunein/v1/reporting/station/{id}`.
- After a station starts the speaker posts `POST /streaming/account/{account}/device/{device}/recent` with
  `<recent><lastplayedat/><sourceid/><name/><location/><contentItemType/></recent>` (`sourceid` is the Marge source id, for example 25 for TuneIn). OCT stores it and answers 201 with the flat `<recent id>` document.
- While OCT is down a TuneIn start fails with `BMX_HTTP_ERROR` (4501); recovery is automatic once OCT is back.

## Stereo pairs

The master forwards the group to `POST /streaming/account/{account}/group/` (trailing slash) and reads `GET /streaming/account/{account}/device/{device}/group/`;
on teardown it calls `DELETE /streaming/account/{account}/group/{id}` (or without id). A group is `<group id><name/><masterDeviceId/><roles><groupRole>(deviceId, role)</groupRole>...</roles></group>`;
no group is `<group/>` with status 200. The master learns the slave from the `ipAddress` of each `groupRole` in `/addGroup`; a `senderIPAddress` in the body marks the receiving speaker as slave.

## Writes the speaker mirrors to Marge

The speaker applies a rename or a preset write only after OCT answered 2xx (a rename: exactly 200); on a 404 it keeps the old state, logs the failure and does not retry.
In `/full` OCT sends the name it knows as `<name>` of the device. The speaker ignores a missing or empty name and takes over a different one
(static analysis). Without an account connection the speaker stores a rename at once and tells nobody; OCT learns it from `/info`.

| Speaker request | OCT |
|---|---|
| `PUT .../device/{device}` body `<device deviceid><name/><macaddress/></device>` (rename) | stores the name, 200 with the `<device>` |
| `PUT .../device/{device}/preset/{n}` body `<preset buttonNumber><sourceid/><name/><username/><location/><contentItemType/><containerArt/></preset>` | stores the slot (an Orion location is unwrapped to the stream URL), 200 with the `<preset>` entry |
| `DELETE .../device/{device}/preset/{n}` (also sent first when a new preset duplicates another slot) | removes the slot, 200 |
| `GET .../device/{device}/recents` (read-back after each recent) | `<recents>` as in `/full` |

In `/full` every preset must carry a `<source>` the speaker knows; a preset without it is silently dropped from the speaker's `/presets`.
OCT therefore announces presets of an unknown source (for example `INTERNET_RADIO` imported earlier) as `LOCAL_INTERNET_RADIO`, which is how they play anyway.

## Media-server sources (`STORED_MUSIC`)

A media server is registered on the speaker with `POST :8090/setMusicServiceAccount`
(`<credentials source="STORED_MUSIC" displayName="..."><user>{UDN}/0</user><pass></pass></credentials>`) and removed with
`removeMusicServiceAccount`. The speaker relays both to Marge; without these routes it answers error 1022 (`MARGE_SET_CRED_FAILED`).
The speaker stores no source id; it identifies the source by type and account (`{UDN}/0`) and writes its own `Sources.xml` entry.

| Speaker request | OCT |
|---|---|
| `POST .../source` body `<source><credential/><username>{UDN}/0</username><sourceproviderid>7</sourceproviderid><sourcename/></source>` (`Content-Type: application/vnd.bose.streaming-v1.2+xml`) | stores the source per account and UDN (UDN in the speaker's spelling), assigns the id, 201 with `<source><sourceID>N</sourceID><sourceProviderID>7</sourceProviderID><createdOn/><updatedOn/></source>` and header `METHOD_NAME: addSource` |
| `DELETE .../source/{id}` | removes the source, 200 with `METHOD_NAME: removeSource`; an unknown id also answers 200 |
| `GET .../sources` | the account's stored media-server sources |

Right after a source change the speaker fetches `/sources` and `/full` again by itself. OCT additionally sends
`<updates deviceID="{device}"><sourcesUpdated/></updates>` to `POST :8090/notification` (best effort, failures are only logged).
Verified on hardware: the body with `deviceID` is answered with HTTP 200 and makes the speaker fetch `/full`; a body without `deviceID`
is answered with error 1019 `CLIENT_XML_ERROR`.

Verified on hardware: the speaker accepts the `POST .../source` answer shape above (201, no error 1022 `MARGE_SET_CRED_FAILED`), then
writes its own `STORED_MUSIC` entry with the UDN in its own spelling and reports the source READY.

### Provider ids and the migration version

`/full` and `GET .../sources` list every stored media server as `STORED_MUSIC` with the same provider id as the speaker's default
`STORED_MUSIC` source: the old id (50) while the speaker's migration version is 0, the catalogue id 7 from version 1. Only the
`POST .../source` answer always says `sourceProviderID` 7. Serving 7 to a speaker on version 0 made it file the server as
`INVALID_SOURCE` (verified on hardware). The other default sources keep the provider ids OCT used before. Switching them to the Bose catalogue ids (AUX 9, AIRPLAY 5, SPOTIFY 15, QPLAY 26, TUNEIN 25, LOCAL_INTERNET_RADIO 11) made the
speaker remove its AIRPLAY, QPLAY and SPOTIFY entries, the ones whose id changed. OCT therefore serves the catalogue ids only to a speaker
whose migration version is 1 or higher; the step from 0 to 1 is not available yet, so every speaker stays on version 0.

`UPNP` and `STORED_MUSIC_MEDIA_RENDERER` stay in `/full`; no effect on the speaker was seen.

Other routes the firmware knows but that were not triggered: `/streaming/support/customersupport`, `/streaming/software/update/account/...`,
`/streaming/music/account/...`, `/streaming/efe/environments`, `/requestToken`, `/navigate`.
