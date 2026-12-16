# ha-vinyl-collection

[![GitHub release](https://img.shields.io/github/v/release/snowmonkeylab/ha-vinyl-collection)](https://github.com/snowmonkeylab/ha-vinyl-collection/releases)
[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-ffdd00?style=flat&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/snowmonkey1)

A Home Assistant custom integration for tracking your vinyl record collection
locally — add records manually or via Discogs lookup, search your collection
instantly while browsing a record shop, and play albums directly through
Spotify from your dashboard.

## Features

- **Local-only storage** — uses Home Assistant's built-in `Store`, no external database
- **Instant search** across artist, album, label, genre, and catalog number
- **Discogs integration** — search Discogs to auto-fill artist, album, year, label, catalog number, and cover art when adding a record; view the tracklist for any search result to confirm you have the right album before adding it; import your entire existing Discogs collection in one go
- **Spotify integration** — link records to Spotify and play them on any Music Assistant speaker with a single tap
- **Wish List** — tag records as wanted, with a dedicated tab separate from your collection
- **Next Buy** — flag the wish list items you plan to buy next; the flag clears automatically once a record moves into your collection
- **Duplicate check** — typing an artist and album warns you if it's already in your collection or wish list, with a one-tap move to your collection for wish list items
- **Multi-user support** — attribute records to household members (HA People), filter the view by person
- **Three sensors** — total collection count, wish list count and Next Buy count, usable in automations and dashboards
- **Custom Lovelace card** — automatically registered on install, no manual resource setup needed
- **Services** for use in automations and scripts: `add_record`, `remove_record`, `update_record`, `search`

## Installation

### Via HACS (recommended)

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=snowmonkeylab&repository=ha-vinyl-collection&category=integration)

1. Click the button above (or: HACS → Integrations → search "Vinyl Collection" → Download)
2. Restart Home Assistant
3. Settings → Devices & Services → Add Integration → "Vinyl Collection"
4. Add a card to your dashboard:

   ```yaml
   type: custom:vinyl-collection-card
   ```

The Lovelace card is registered automatically — no manual resource setup required.

### Manual

Copy `custom_components/vinyl_collection` into your `config/custom_components/`
directory, restart Home Assistant, then add the integration via the UI.

## Configuration

During setup and via **Settings → Devices & Services → Vinyl Collection → Configure**:

| Option | Description |
| --- | --- |
| **Discogs API Token** | Optional. Generate a free personal token at [discogs.com/settings/developers](https://www.discogs.com/settings/developers). Required when Discogs is enabled. |
| **Enable Discogs integration** | Allow the card to search Discogs for records and fetch cover art. |
| **Import my existing Discogs collection** | Shown once your Discogs token is validated. Imports every vinyl release already in your Discogs collection as a record, skipping anything already in your collection (matched by Discogs ID) — safe to run again later to pick up new additions. Also available anytime afterward via the `vinyl_collection.import_discogs_collection` service. |
| **Enable Spotify integration** | Allow the card to search Spotify and link records for playback. Requires the [Home Assistant Spotify integration](https://www.home-assistant.io/integrations/spotify/). For speaker playback, [Music Assistant](https://music-assistant.io) must also be installed. |

## Using the Card

### Adding a record

1. Click **+ Add Record**
2. Optionally search Discogs to auto-fill fields — each result has a **Tracks** button that fetches the full tracklist so you can confirm you have the right album or pressing before selecting it
3. Select a result to populate artist, album, year, label, catalog number, and cover art
4. Fill in or adjust artist, album, year, genre, and rating
5. Switch on **Wish List** if this is a record you want but don't yet own, and **Next Buy** (greyed out until Wish List is on) if it's the one you're planning to buy next
6. If multiple HA People are configured, tap profile pictures under **Owner** to attribute the record
7. If Spotify is enabled, click **Search Spotify** to link the record — this enables the play button in the table. Once linked, the Spotify line in the record window shows **Play** and **Change**
8. Click **Add to Collection**

### Viewing a tracklist

For any record, open it and click **View tracklist** (or use **Tracklist** in the row's menu). The tracklist is fetched from Discogs the first time and saved to the record, so later opens are instant and don't contact Discogs.

Records added before tracklist support don't know whether their Discogs ID is a release or a master, and Discogs reuses the same numbers for both. The first time you open the tracklist for one of these, the integration checks both and uses the one whose artist and album match the record (ignoring case, punctuation and spacing). If exactly one matches, its tracklist is shown and saved. If neither or both match, the card offers a Discogs search instead (see below). If Discogs can't be reached, the card says the tracklist couldn't be found automatically and nothing is changed. This needs Discogs to be enabled in the integration options.

#### Linking a record to Discogs

Records added by hand (or whose old Discogs ID couldn't be matched) aren't linked to Discogs. Their tracklist view says so and shows a Discogs search, pre-filled with the record's artist and album and run straight away. Edit the search and press **Search** (or Enter) to try again. Pick the right release from the results (vinyl only) to link it: its Discogs ID, type and tracklist are saved to the record and the tracklist is shown. Linking also fills in the cover, year, label and catalog number, but only where the record doesn't have them already. It never changes the artist, album, genre, rating, owners or wish-list state. Nothing is saved until you pick a result. This needs Discogs to be enabled with a token in the integration options; without that, the view says Discogs needs to be set up.

### Wish List

The card has two tabs — **Collection** and **Wish List**. Records marked as wish list items appear only in the Wish List tab, keeping your owned records separate from ones you're looking for.

When adding a new record, use the **Wish List** toggle to put it on the wish list. Editing a wish list record shows a small **Wish List** pill beside the window title, a **Next Buy** switch on the same line as **Owner** (saved with **Save Changes**), and an **Add to Collection** button: it saves any changes you made and moves the record into your collection. Wish list rows (and the three-dot menu on mobile) have quick actions to toggle **Next Buy** and **Add to Collection** without opening the record, and the duplicate notice has the same **Add to Collection** button when you re-add a wish list record. Once a record is in your collection it can't be put back on the wish list, and any **Next Buy** flag is cleared automatically.

The add and edit window is sized to fit without scrolling on phones (down to 360×640, portrait or landscape), tablets and desktops. On very small screens, with a large system font or with the on-screen keyboard open, the title and the action buttons stay in place and the fields scroll between them.

### Playing a record

Records linked to Spotify show a green Spotify icon in the table. Tap it to choose which Music Assistant speaker to play on. [Music Assistant](https://music-assistant.io) must be installed for speaker playback.

### Multi-user / family collections

If you have multiple [People](https://www.home-assistant.io/integrations/person/) configured in Home Assistant, circular profile picture filters appear in the toolbar. Tap a person to filter the table to their records. Multiple people can be selected at once. Records with no owner set appear for everyone.

### Searching your collection

Use the search bar to filter across artist, album, label, genre, and catalog number in real time.

## Sensors

| Sensor | Description |
| --- | --- |
| `sensor.vinyl_collection_total_records` | Number of records in your collection (excludes wish list) |
| `sensor.vinyl_collection_wish_list` | Number of records on your wish list |
| `sensor.vinyl_collection_next_buy` | Number of wish list records flagged Next Buy |

The Total Records sensor also has these attributes:

- `total_including_wishlist` — number of records including the wish list
- `by_genre` — collection records per genre, e.g. `{"Jazz": 12, "Rock": 8, "Unknown": 2}`, sorted by count with the biggest genre first (ties keep the order genres were first added). Wish list records are excluded, genres differing only in case or surrounding spaces are counted together (shown with the first spelling seen), and records without a genre count as `Unknown`. Use it in templates, e.g. `{{ state_attr('sensor.vinyl_collection_total_records', 'by_genre')['Jazz'] }}`.
- `by_owner` — collection records per owner, e.g. `{"James": 120, "Sam": 45}`, keyed by each owner's person name in Home Assistant and sorted by count with the biggest first (ties keep the order owners were first seen). Wish list records are excluded. A record owned by several people counts once for each of them, so the totals can add up to more than the sensor's state. Records with no owner count as `Unassigned` (left out when there are none), people with the same name are counted together, and an owner whose person has been deleted shows by ID without the `person.` prefix (e.g. `sam`). Names are looked up when the sensor updates, so renaming a person shows after the next record is added, removed or edited. E.g. `{{ state_attr('sensor.vinyl_collection_total_records', 'by_owner')['James'] }}`.

The Wish List sensor has a matching attribute:

- `by_genre` — wish list records per genre (including records flagged Next Buy), with the same counting, merging and ordering rules as Total Records' `by_genre`. Collection records are excluded, and a record moved to your collection drops out of it. E.g. `{{ state_attr('sensor.vinyl_collection_wish_list', 'by_genre') }}`.

## Services

| Service | Description |
| --- | --- |
| `vinyl_collection.add_record` | Add a record (`artist`, `album` required) |
| `vinyl_collection.remove_record` | Remove a record by `record_id` |
| `vinyl_collection.update_record` | Update fields on an existing record |
| `vinyl_collection.search` | Search the collection; returns `results`, `count`, `exact_match` |
| `vinyl_collection.lookup_discogs` | Search Discogs for a release; returns metadata and cover art |
| `vinyl_collection.get_discogs_tracks` | Fetch the tracklist for a Discogs release or master; returns `tracks`, `count` |
| `vinyl_collection.recover_discogs_tracks` | For a record with a Discogs ID but no stored release/master type, find which one matches its artist and album and save its type and tracklist; returns `found`, `tracks`, `count`, `resource_type` (or `reason`) |
| `vinyl_collection.link_discogs_release` | Link a record that has no Discogs ID (or an unrecoverable one) to a Discogs release or master; saves its ID, type and tracklist and fills in only empty cover, year, label and catalog number; returns `record`, `resource_type`, `tracks`, `count` |
| `vinyl_collection.import_discogs_collection` | Import your existing Discogs collection, skipping duplicates by Discogs ID; returns `imported`, `skipped_duplicates`, `skipped_non_vinyl`, `skipped_invalid`, `total_found` |
| `vinyl_collection.get_config` | Returns integration config state |

All services support response data, making them usable from scripts and automations.
