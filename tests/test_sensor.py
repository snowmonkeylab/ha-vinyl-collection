"""Tests for the Vinyl Collection sensors."""
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.vinyl_collection.const import DOMAIN

TOTAL = "sensor.vinyl_collection_total_records"


@pytest.fixture
async def entry(hass):
    entry = MockConfigEntry(
        domain=DOMAIN, title="Vinyl Collection", data={"name": "Vinyl Collection"}
    )
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _call(hass, service, data):
    result = await hass.services.async_call(
        DOMAIN, service, data, blocking=True, return_response=True
    )
    await hass.async_block_till_done()
    return result


async def _add(hass, album, genre=None, **extra):
    data = {"artist": "Artist", "album": album, **extra}
    if genre is not None:
        data["genre"] = genre
    return (await _call(hass, "add_record", data))["record"]


def _by_genre(hass):
    return hass.states.get(TOTAL).attributes["by_genre"]


async def test_empty_collection(hass, entry):
    state = hass.states.get(TOTAL)
    assert state.state == "0"
    assert state.attributes["by_genre"] == {}
    assert state.attributes["total_including_wishlist"] == 0


async def test_genre_counts(hass, entry):
    await _add(hass, "A", "Jazz")
    await _add(hass, "B", "Jazz")
    await _add(hass, "C", "Rock")
    assert _by_genre(hass) == {"Jazz": 2, "Rock": 1}


async def test_wishlist_excluded(hass, entry):
    await _add(hass, "A", "Jazz")
    await _add(hass, "B", "Jazz", is_wishlist=True)
    await _add(hass, "C", "Rock", is_wishlist=True)
    state = hass.states.get(TOTAL)
    assert state.attributes["by_genre"] == {"Jazz": 1}
    assert state.attributes["total_including_wishlist"] == 3


async def test_missing_genre_is_unknown(hass, entry):
    await _add(hass, "A")
    await _add(hass, "B", "")
    await _add(hass, "C", "   ")
    await _add(hass, "D", "Soul")
    assert _by_genre(hass) == {"Unknown": 3, "Soul": 1}


async def test_none_genre_in_stored_record_is_unknown(hass, entry):
    store = hass.data[DOMAIN][entry.entry_id]
    store.records["legacy"] = {"record_id": "legacy", "artist": "X", "album": "Y", "genre": None}
    store.records["older"] = {"record_id": "older", "artist": "X", "album": "Z"}
    hass.bus.async_fire(f"{DOMAIN}_data_updated")
    await hass.async_block_till_done()
    assert _by_genre(hass) == {"Unknown": 2}


async def test_sorted_by_count_highest_first(hass, entry):
    await _add(hass, "A", "Soul")
    await _add(hass, "B", "Rock")
    await _add(hass, "C", "Jazz")
    await _add(hass, "D", "Jazz")
    await _add(hass, "E", "Jazz")
    await _add(hass, "F", "Rock")
    await _add(hass, "G", "Funk")
    # Highest count first; ties keep first-seen order (Soul before Funk).
    assert list(_by_genre(hass).items()) == [
        ("Jazz", 3), ("Rock", 2), ("Soul", 1), ("Funk", 1)
    ]


async def test_order_updates_when_counts_change(hass, entry):
    first = await _add(hass, "A", "Jazz")
    await _add(hass, "B", "Jazz")
    await _add(hass, "C", "Rock")
    assert list(_by_genre(hass)) == ["Jazz", "Rock"]
    await _call(hass, "update_record", {"record_id": first["record_id"], "genre": "Rock"})
    assert list(_by_genre(hass)) == ["Rock", "Jazz"]


async def test_case_and_whitespace_merged(hass, entry):
    await _add(hass, "A", "Hip Hop")
    await _add(hass, "B", "hip hop")
    await _add(hass, "C", "  HIP HOP ")
    assert _by_genre(hass) == {"Hip Hop": 3}


async def test_updates_on_edit_and_remove(hass, entry):
    first = await _add(hass, "A", "Jazz")
    second = await _add(hass, "B", "Rock")
    await _call(hass, "update_record", {"record_id": first["record_id"], "genre": "Rock"})
    assert _by_genre(hass) == {"Rock": 2}
    await _call(hass, "remove_record", {"record_id": first["record_id"]})
    assert _by_genre(hass) == {"Rock": 1}
    await _call(hass, "update_record", {"record_id": second["record_id"], "is_wishlist": True})
    assert _by_genre(hass) == {}
