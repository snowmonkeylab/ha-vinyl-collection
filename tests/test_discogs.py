"""Tests for the Discogs lookup, tracklist and collection import."""
from unittest.mock import patch

import aiohttp

import pytest
from homeassistant.exceptions import HomeAssistantError
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.vinyl_collection import async_import_discogs_collection
from custom_components.vinyl_collection.const import DISCOGS_IDENTITY_URL, DOMAIN
from custom_components.vinyl_collection.store import VinylCollectionStore

COLLECTION_URL = "https://api.discogs.com/users/tester/collection/folders/0/releases"


def _release(rid, artist="Artist", title="Album", formats=None, **extra):
    info = {
        "id": rid,
        "title": title,
        "artists": [{"name": artist}],
        "formats": formats if formats is not None else [{"name": "Vinyl", "descriptions": ["LP"]}],
    }
    info.update(extra)
    return {"basic_information": info}


@pytest.fixture(autouse=True)
def no_sleep():
    with patch("custom_components.vinyl_collection.asyncio.sleep"):
        yield


@pytest.fixture
async def store(hass):
    store = VinylCollectionStore(hass)
    await store.async_load()
    return store


async def test_import_filters_and_counts(hass, store, aioclient_mock):
    aioclient_mock.get(DISCOGS_IDENTITY_URL, json={"username": "tester"})
    aioclient_mock.get(
        COLLECTION_URL,
        json={
            "pagination": {"pages": 1},
            "releases": [
                _release(1, "Miles Davis", "Kind of Blue", year=1959,
                         labels=[{"name": "Columbia", "catno": "CL 1355"}], genres=["Jazz"],
                         cover_image="https://img.example/1.jpg"),
                _release(2, formats=[{"name": "CD", "descriptions": []}]),
                _release(3, formats=[{"name": "CD"}, {"name": "Vinyl", "descriptions": ["LP"]}]),
                _release(4, artist="", title="No Artist"),
                {"basic_information": {"title": "No id", "artists": [{"name": "X"}]}},
                _release(1, "Miles Davis", "Kind of Blue"),
            ],
        },
    )

    result = await async_import_discogs_collection(hass, store, "tok")

    assert result == {
        "imported": 2,
        "skipped_duplicates": 1,
        "skipped_non_vinyl": 1,
        "skipped_invalid": 2,
        "total_found": 6,
    }
    miles = store.find_by_artist_album("Miles Davis", "Kind of Blue")
    assert miles["discogs_id"] == "1"
    assert miles["label"] == "Columbia"
    assert miles["catalog_number"] == "CL 1355"
    assert miles["genre"] == "Jazz"
    assert miles["year"] == 1959


async def test_import_skips_existing_discogs_ids(hass, store, aioclient_mock):
    await store.async_add_record({"artist": "A", "album": "B", "discogs_id": "1"})
    aioclient_mock.get(DISCOGS_IDENTITY_URL, json={"username": "tester"})
    aioclient_mock.get(
        COLLECTION_URL, json={"pagination": {"pages": 1}, "releases": [_release(1)]}
    )
    result = await async_import_discogs_collection(hass, store, "tok")
    assert result["imported"] == 0
    assert result["skipped_duplicates"] == 1
    assert store.count == 1


async def test_import_drops_unsafe_cover_but_keeps_record(hass, store, aioclient_mock):
    aioclient_mock.get(DISCOGS_IDENTITY_URL, json={"username": "tester"})
    aioclient_mock.get(
        COLLECTION_URL,
        json={
            "pagination": {"pages": 1},
            "releases": [_release(1, cover_image='https://x.example/a"b.jpg')],
        },
    )
    await async_import_discogs_collection(hass, store, "tok")
    assert "cover_url" not in next(iter(store.records.values()))


async def test_import_follows_pagination(hass, store, aioclient_mock):
    aioclient_mock.get(DISCOGS_IDENTITY_URL, json={"username": "tester"})
    aioclient_mock.get(
        COLLECTION_URL,
        json={"pagination": {"pages": 2}, "releases": [_release(1)]},
    )
    result = await async_import_discogs_collection(hass, store, "tok")
    # same mocked page returned twice: second copy is a duplicate by discogs_id
    assert result["imported"] == 1
    assert result["skipped_duplicates"] == 1
    assert aioclient_mock.call_count == 3


async def test_import_identity_failure(hass, store, aioclient_mock):
    aioclient_mock.get(DISCOGS_IDENTITY_URL, status=401)
    with pytest.raises(HomeAssistantError, match="401"):
        await async_import_discogs_collection(hass, store, "bad")


async def test_import_collection_failure(hass, store, aioclient_mock):
    aioclient_mock.get(DISCOGS_IDENTITY_URL, json={"username": "tester"})
    aioclient_mock.get(COLLECTION_URL, status=500)
    with pytest.raises(HomeAssistantError, match="500"):
        await async_import_discogs_collection(hass, store, "tok")


@pytest.fixture
async def discogs_entry(hass):
    entry = MockConfigEntry(
        domain=DOMAIN, data={"name": "V", "discogs_enabled": True, "discogs_token": "tok"}
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _call(hass, service, data):
    return await hass.services.async_call(
        DOMAIN, service, data, blocking=True, return_response=True
    )


async def test_lookup_parses_and_filters(hass, discogs_entry, aioclient_mock):
    aioclient_mock.get(
        "https://api.discogs.com/database/search",
        json={
            "results": [
                {"id": 10, "type": "master", "title": "Miles Davis - Kind of Blue",
                 "year": "1959", "format": ["Vinyl", "LP"], "label": ["Columbia"],
                 "genre": ["Jazz"], "catno": "CL 1355", "thumb": "https://i.example/t.jpg"},
                {"id": 11, "type": "release", "title": "CD Only", "format": ["CD"]},
                {"id": 12, "type": "artist", "title": "Someone"},
                {"id": 13, "type": "release", "title": "No Separator", "year": "n/a",
                 "format": ["LP"], "style": ["Bop"]},
            ]
        },
    )
    result = await _call(hass, "lookup_discogs", {"query": "kind of blue"})
    assert result["count"] == 2
    first, second = result["results"]
    assert (first["artist"], first["album"], first["year"]) == ("Miles Davis", "Kind of Blue", 1959)
    assert first["resource_type"] == "master"
    assert first["cover_url"] == "https://i.example/t.jpg"
    assert (second["artist"], second["album"], second["year"]) == ("", "No Separator", None)
    assert second["genre"] == "Bop"
    assert result["has_token"] is True


async def test_get_tracks_skips_headings(hass, discogs_entry, aioclient_mock):
    aioclient_mock.get(
        "https://api.discogs.com/releases/99",
        json={
            "tracklist": [
                {"type_": "heading", "title": "Side A"},
                {"type_": "track", "position": "A1", "title": "So What", "duration": "9:22"},
                {"position": "A2", "title": "Freddie Freeloader"},
            ]
        },
    )
    result = await _call(hass, "get_discogs_tracks", {"discogs_id": "99"})
    assert result["count"] == 2
    assert result["tracks"][0] == {"position": "A1", "title": "So What", "duration": "9:22"}


async def test_get_tracks_uses_master_url(hass, discogs_entry, aioclient_mock):
    aioclient_mock.get("https://api.discogs.com/masters/5", json={"tracklist": []})
    result = await _call(
        hass, "get_discogs_tracks", {"discogs_id": "5", "resource_type": "master"}
    )
    assert result["count"] == 0


async def test_lookup_api_error(hass, discogs_entry, aioclient_mock):
    aioclient_mock.get("https://api.discogs.com/database/search", status=429)
    with pytest.raises(HomeAssistantError, match="429"):
        await _call(hass, "lookup_discogs", {"query": "x"})


RELEASE_URL = "https://api.discogs.com/releases/{}"
MASTER_URL = "https://api.discogs.com/masters/{}"


def _entry_json(artist, title, tracks=(("A1", "Track"),), extra_artists=()):
    return {
        "title": title,
        "artists": [{"name": artist, "join": "&" if extra_artists else ""}]
        + [{"name": a, "join": ""} for a in extra_artists],
        "tracklist": [{"type_": "heading", "title": "Side A"}]
        + [{"type_": "track", "position": p, "title": t, "duration": "3:00"} for p, t in tracks],
    }


async def _legacy_record(hass, artist="Miles Davis", album="Kind of Blue", discogs_id="7"):
    """A record added before tracklist support: discogs_id but no resource type."""
    result = await _call(
        hass, "add_record", {"artist": artist, "album": album, "discogs_id": discogs_id}
    )
    return result["record"]["record_id"]


def _stored(hass, entry, record_id):
    return hass.data[DOMAIN][entry.entry_id].records[record_id]


async def test_recover_release_match_saves_type_and_tracks(hass, discogs_entry, aioclient_mock):
    record_id = await _legacy_record(hass)
    aioclient_mock.get(RELEASE_URL.format(7), json=_entry_json("Miles Davis", "Kind Of Blue",
                                                              tracks=[("A1", "So What")]))
    aioclient_mock.get(MASTER_URL.format(7), status=404)

    result = await _call(hass, "recover_discogs_tracks", {"record_id": record_id})

    assert result["found"] is True
    assert result["resource_type"] == "release"
    assert result["tracks"] == [{"position": "A1", "title": "So What", "duration": "3:00"}]
    stored = _stored(hass, discogs_entry, record_id)
    assert stored["discogs_resource_type"] == "release"
    assert stored["tracks"] == result["tracks"]

    # Later opens are served from the record without calling Discogs again.
    calls = aioclient_mock.call_count
    again = await _call(hass, "recover_discogs_tracks", {"record_id": record_id})
    assert again["tracks"] == result["tracks"]
    assert aioclient_mock.call_count == calls


async def test_recover_master_match(hass, discogs_entry, aioclient_mock):
    record_id = await _legacy_record(hass, "Simon & Garfunkel", "Bookends", "8")
    aioclient_mock.get(RELEASE_URL.format(8), status=404)
    aioclient_mock.get(MASTER_URL.format(8), json=_entry_json(
        "Simon", "Bookends", tracks=[("A1", "Bookends Theme")], extra_artists=["Garfunkel"]))

    result = await _call(hass, "recover_discogs_tracks", {"record_id": record_id})

    assert result["found"] is True
    assert result["resource_type"] == "master"
    assert _stored(hass, discogs_entry, record_id)["discogs_resource_type"] == "master"


async def test_recover_id_collision_picks_the_matching_one(hass, discogs_entry, aioclient_mock):
    # Imported records keep Discogs' "(2)" suffix and may differ in punctuation/case.
    record_id = await _legacy_record(hass, "Nirvana (2)", "  nevermind ", "9")
    aioclient_mock.get(RELEASE_URL.format(9), json=_entry_json("Someone Else", "Other Album",
                                                              tracks=[("A1", "Wrong")]))
    aioclient_mock.get(MASTER_URL.format(9), json=_entry_json("Nirvana", "Nevermind.",
                                                             tracks=[("1", "Breed")]))

    result = await _call(hass, "recover_discogs_tracks", {"record_id": record_id})

    assert result["found"] is True
    assert result["resource_type"] == "master"
    assert [t["title"] for t in result["tracks"]] == ["Breed"]


async def test_recover_neither_matches_saves_nothing(hass, discogs_entry, aioclient_mock):
    record_id = await _legacy_record(hass)
    aioclient_mock.get(RELEASE_URL.format(7), json=_entry_json("Other", "Album"))
    aioclient_mock.get(MASTER_URL.format(7), status=404)

    result = await _call(hass, "recover_discogs_tracks", {"record_id": record_id})

    assert result == {"found": False, "reason": "no_match", "tracks": [], "count": 0}
    stored = _stored(hass, discogs_entry, record_id)
    assert "discogs_resource_type" not in stored
    assert "tracks" not in stored


async def test_recover_both_match_is_ambiguous(hass, discogs_entry, aioclient_mock):
    record_id = await _legacy_record(hass)
    aioclient_mock.get(RELEASE_URL.format(7), json=_entry_json("Miles Davis", "Kind of Blue"))
    aioclient_mock.get(MASTER_URL.format(7), json=_entry_json("Miles Davis", "Kind of Blue"))

    result = await _call(hass, "recover_discogs_tracks", {"record_id": record_id})

    assert result["found"] is False
    assert result["reason"] == "ambiguous"
    assert "discogs_resource_type" not in _stored(hass, discogs_entry, record_id)


@pytest.mark.parametrize("master_status", [500, 429])
async def test_recover_discogs_error_saves_nothing(hass, discogs_entry, aioclient_mock, master_status):
    record_id = await _legacy_record(hass)
    # Release matches, but the master couldn't be checked: can't rule out a
    # collision, so nothing is saved.
    aioclient_mock.get(RELEASE_URL.format(7), json=_entry_json("Miles Davis", "Kind of Blue"))
    aioclient_mock.get(MASTER_URL.format(7), status=master_status)

    with pytest.raises(HomeAssistantError, match=str(master_status)):
        await _call(hass, "recover_discogs_tracks", {"record_id": record_id})
    stored = _stored(hass, discogs_entry, record_id)
    assert "discogs_resource_type" not in stored
    assert "tracks" not in stored


async def test_recover_unreachable_discogs(hass, discogs_entry, aioclient_mock):
    record_id = await _legacy_record(hass)
    aioclient_mock.get(RELEASE_URL.format(7), exc=aiohttp.ClientError("boom"))
    with pytest.raises(HomeAssistantError, match="Failed to reach"):
        await _call(hass, "recover_discogs_tracks", {"record_id": record_id})


async def test_recover_refuses_record_with_stored_type(hass, discogs_entry, aioclient_mock):
    result = await _call(hass, "add_record", {
        "artist": "A", "album": "B", "discogs_id": "7", "discogs_resource_type": "master",
    })
    with pytest.raises(HomeAssistantError, match="already has"):
        await _call(hass, "recover_discogs_tracks", {"record_id": result["record"]["record_id"]})
    assert aioclient_mock.call_count == 0


async def test_recover_requires_discogs_enabled(hass, aioclient_mock):
    entry = MockConfigEntry(domain=DOMAIN, data={"name": "V", "discogs_enabled": False})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    record_id = await _legacy_record(hass)
    with pytest.raises(HomeAssistantError, match="disabled"):
        await _call(hass, "recover_discogs_tracks", {"record_id": record_id})
    assert aioclient_mock.call_count == 0


def _release_json(tracks=(("A1", "So What"),), year=1959, labels=None, images=None):
    return {
        "title": "Kind of Blue",
        "year": year,
        "labels": labels if labels is not None else [{"name": "Columbia", "catno": "CL 1355"}],
        "images": images if images is not None else [
            {"type": "secondary", "uri": "https://i.example/back.jpg"},
            {"type": "primary", "uri": "https://i.example/front.jpg"},
        ],
        "tracklist": [{"type_": "heading", "title": "Side A"}]
        + [{"type_": "track", "position": p, "title": t, "duration": "9:22"} for p, t in tracks],
    }


async def test_link_saves_id_type_tracks_and_fills_empty_fields(hass, discogs_entry, aioclient_mock):
    result = await _call(hass, "add_record", {"artist": "Miles Davis", "album": "Kind of Blue"})
    record_id = result["record"]["record_id"]
    aioclient_mock.get(RELEASE_URL.format(42), json=_release_json())

    result = await _call(hass, "link_discogs_release", {
        "record_id": record_id, "discogs_id": "42", "resource_type": "release",
    })

    expected_tracks = [{"position": "A1", "title": "So What", "duration": "9:22"}]
    assert result["tracks"] == expected_tracks
    assert result["count"] == 1
    assert result["resource_type"] == "release"
    stored = _stored(hass, discogs_entry, record_id)
    assert stored["discogs_id"] == "42"
    assert stored["discogs_resource_type"] == "release"
    assert stored["tracks"] == expected_tracks
    assert stored["cover_url"] == "https://i.example/front.jpg"
    assert stored["year"] == 1959
    assert stored["label"] == "Columbia"
    assert stored["catalog_number"] == "CL 1355"
    assert result["record"] == stored


async def test_link_master(hass, discogs_entry, aioclient_mock):
    result = await _call(hass, "add_record", {"artist": "Miles Davis", "album": "Kind of Blue"})
    record_id = result["record"]["record_id"]
    aioclient_mock.get(MASTER_URL.format(5), json=_release_json(labels=[], year=0, images=[]))

    await _call(hass, "link_discogs_release", {
        "record_id": record_id, "discogs_id": "5", "resource_type": "master",
    })

    stored = _stored(hass, discogs_entry, record_id)
    assert stored["discogs_resource_type"] == "master"
    for key in ("year", "label", "catalog_number", "cover_url"):
        assert key not in stored


async def test_link_never_overwrites_existing_fields(hass, discogs_entry, aioclient_mock):
    original = {
        "artist": "Miles Davis", "album": "Kind of Blue (Mono)", "year": 1997,
        "genre": "Modal", "label": "Legacy", "catalog_number": "CK 64935",
        "cover_url": "https://mine.example/cover.jpg", "rating": 5,
        "owned_by": ["person.james"],
    }
    result = await _call(hass, "add_record", original)
    record_id = result["record"]["record_id"]
    aioclient_mock.get(RELEASE_URL.format(42), json=_release_json())

    await _call(hass, "link_discogs_release", {
        "record_id": record_id, "discogs_id": "42", "resource_type": "release",
    })

    stored = _stored(hass, discogs_entry, record_id)
    for key, value in original.items():
        assert stored[key] == value
    assert stored["discogs_id"] == "42"
    assert stored["is_wishlist"] is False


async def test_link_wishlist_record_stays_on_wishlist(hass, discogs_entry, aioclient_mock):
    result = await _call(hass, "add_record", {
        "artist": "Miles Davis", "album": "Kind of Blue", "is_wishlist": True, "is_next_buy": True,
    })
    record_id = result["record"]["record_id"]
    aioclient_mock.get(RELEASE_URL.format(42), json=_release_json())

    await _call(hass, "link_discogs_release", {
        "record_id": record_id, "discogs_id": "42", "resource_type": "release",
    })

    stored = _stored(hass, discogs_entry, record_id)
    assert stored["is_wishlist"] is True
    assert stored["is_next_buy"] is True
    assert stored["discogs_id"] == "42"
    assert len(stored["tracks"]) == 1


async def test_link_replaces_unrecovered_legacy_id(hass, discogs_entry, aioclient_mock):
    # #64 recovery couldn't match the bare legacy ID: the user picks the right one.
    record_id = await _legacy_record(hass)
    aioclient_mock.get(RELEASE_URL.format(42), json=_release_json())

    await _call(hass, "link_discogs_release", {
        "record_id": record_id, "discogs_id": "42", "resource_type": "release",
    })

    stored = _stored(hass, discogs_entry, record_id)
    assert stored["discogs_id"] == "42"
    assert stored["discogs_resource_type"] == "release"


async def test_link_refuses_already_linked_record(hass, discogs_entry, aioclient_mock):
    result = await _call(hass, "add_record", {
        "artist": "A", "album": "B", "discogs_id": "7", "discogs_resource_type": "release",
    })
    with pytest.raises(HomeAssistantError, match="already linked"):
        await _call(hass, "link_discogs_release", {
            "record_id": result["record"]["record_id"], "discogs_id": "42", "resource_type": "release",
        })
    assert aioclient_mock.call_count == 0


async def test_link_discogs_error_saves_nothing(hass, discogs_entry, aioclient_mock):
    result = await _call(hass, "add_record", {"artist": "A", "album": "B"})
    record_id = result["record"]["record_id"]
    aioclient_mock.get(RELEASE_URL.format(42), status=404)

    with pytest.raises(HomeAssistantError, match="404"):
        await _call(hass, "link_discogs_release", {
            "record_id": record_id, "discogs_id": "42", "resource_type": "release",
        })
    stored = _stored(hass, discogs_entry, record_id)
    assert "discogs_id" not in stored
    assert "tracks" not in stored


async def test_link_requires_discogs_enabled(hass, aioclient_mock):
    entry = MockConfigEntry(domain=DOMAIN, data={"name": "V", "discogs_enabled": False})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    result = await _call(hass, "add_record", {"artist": "A", "album": "B"})
    record_id = result["record"]["record_id"]
    with pytest.raises(HomeAssistantError, match="disabled"):
        await _call(hass, "link_discogs_release", {
            "record_id": record_id, "discogs_id": "42", "resource_type": "release",
        })
    assert aioclient_mock.call_count == 0
    assert "discogs_id" not in _stored(hass, entry, record_id)
