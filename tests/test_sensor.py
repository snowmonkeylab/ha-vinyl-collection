"""Tests for the Vinyl Collection sensors."""
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.vinyl_collection.const import DOMAIN

TOTAL = "sensor.vinyl_collection_total_records"
WISHLIST = "sensor.vinyl_collection_wish_list"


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


def _wishlist_by_genre(hass):
    return hass.states.get(WISHLIST).attributes["by_genre"]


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


# --- Wish List sensor by_genre ---


async def test_wishlist_empty(hass, entry):
    await _add(hass, "A", "Jazz")
    state = hass.states.get(WISHLIST)
    assert state.state == "0"
    assert state.attributes["by_genre"] == {}


async def test_wishlist_genre_counts_include_next_buy(hass, entry):
    await _add(hass, "A", "Jazz", is_wishlist=True)
    await _add(hass, "B", "Jazz", is_wishlist=True, is_next_buy=True)
    await _add(hass, "C", "Rock", is_wishlist=True, is_next_buy=True)
    assert _wishlist_by_genre(hass) == {"Jazz": 2, "Rock": 1}


async def test_wishlist_excludes_collection(hass, entry):
    await _add(hass, "A", "Jazz")
    await _add(hass, "B", "Soul")
    await _add(hass, "C", "Rock", is_wishlist=True)
    assert _wishlist_by_genre(hass) == {"Rock": 1}
    # Total Records' breakdown is unchanged.
    assert _by_genre(hass) == {"Jazz": 1, "Soul": 1}


async def test_wishlist_missing_genre_is_unknown(hass, entry):
    await _add(hass, "A", is_wishlist=True)
    await _add(hass, "B", "", is_wishlist=True)
    await _add(hass, "C", "   ", is_wishlist=True)
    await _add(hass, "D", "Soul", is_wishlist=True)
    store = hass.data[DOMAIN][entry.entry_id]
    store.records["legacy"] = {
        "record_id": "legacy", "artist": "X", "album": "Y", "genre": None, "is_wishlist": True
    }
    hass.bus.async_fire(f"{DOMAIN}_data_updated")
    await hass.async_block_till_done()
    assert _wishlist_by_genre(hass) == {"Unknown": 4, "Soul": 1}


async def test_wishlist_case_and_whitespace_merged(hass, entry):
    await _add(hass, "A", "Hip Hop", is_wishlist=True)
    await _add(hass, "B", "hip hop", is_wishlist=True)
    await _add(hass, "C", "  HIP HOP ", is_wishlist=True)
    assert _wishlist_by_genre(hass) == {"Hip Hop": 3}


async def test_wishlist_sorted_by_count_highest_first(hass, entry):
    await _add(hass, "A", "Soul", is_wishlist=True)
    await _add(hass, "B", "Rock", is_wishlist=True)
    await _add(hass, "C", "Jazz", is_wishlist=True)
    await _add(hass, "D", "Jazz", is_wishlist=True)
    await _add(hass, "E", "Rock", is_wishlist=True)
    await _add(hass, "F", "Jazz", is_wishlist=True)
    await _add(hass, "G", "Funk", is_wishlist=True)
    assert list(_wishlist_by_genre(hass).items()) == [
        ("Jazz", 3), ("Rock", 2), ("Soul", 1), ("Funk", 1)
    ]


async def test_wishlist_updates_on_edit_remove_and_move(hass, entry):
    first = await _add(hass, "A", "Jazz", is_wishlist=True)
    second = await _add(hass, "B", "Rock", is_wishlist=True, is_next_buy=True)
    third = await _add(hass, "C", "Rock", is_wishlist=True)
    assert _wishlist_by_genre(hass) == {"Rock": 2, "Jazz": 1}
    await _call(hass, "update_record", {"record_id": first["record_id"], "genre": "Rock"})
    assert _wishlist_by_genre(hass) == {"Rock": 3}
    await _call(hass, "remove_record", {"record_id": third["record_id"]})
    assert _wishlist_by_genre(hass) == {"Rock": 2}
    # Move to collection: leaves the wish list breakdown, joins Total Records'.
    await _call(hass, "update_record", {"record_id": second["record_id"], "is_wishlist": False})
    assert _wishlist_by_genre(hass) == {"Rock": 1}
    assert _by_genre(hass) == {"Rock": 1}
    assert hass.states.get(WISHLIST).state == "1"


# --- Total Records by_owner ---


def _by_owner(hass):
    return hass.states.get(TOTAL).attributes["by_owner"]


def _person(hass, object_id, name):
    hass.states.async_set(f"person.{object_id}", "home", {"friendly_name": name})


async def test_owner_empty(hass, entry):
    assert _by_owner(hass) == {}


async def test_owner_uses_friendly_name(hass, entry):
    _person(hass, "james", "James")
    _person(hass, "sam", "Sam")
    await _add(hass, "A", owned_by=["person.james"])
    await _add(hass, "B", owned_by=["person.james"])
    await _add(hass, "C", owned_by=["person.sam"])
    assert _by_owner(hass) == {"James": 2, "Sam": 1}


async def test_owner_rename_shows_after_next_change(hass, entry):
    _person(hass, "james", "James")
    await _add(hass, "A", owned_by=["person.james"])
    assert _by_owner(hass) == {"James": 1}
    _person(hass, "james", "Jim")
    await _add(hass, "B", owned_by=["person.james"])
    assert _by_owner(hass) == {"Jim": 2}


async def test_owner_deleted_person_uses_id(hass, entry):
    _person(hass, "james", "James")
    await _add(hass, "A", owned_by=["person.james"])
    await _add(hass, "B", owned_by=["person.sam"])
    assert _by_owner(hass) == {"James": 1, "sam": 1}


async def test_owner_same_friendly_name_merged(hass, entry):
    _person(hass, "sam", "Sam")
    _person(hass, "sam_2", "Sam")
    await _add(hass, "A", owned_by=["person.sam"])
    await _add(hass, "B", owned_by=["person.sam_2"])
    assert _by_owner(hass) == {"Sam": 2}


async def test_owner_shared_record_counts_for_each(hass, entry):
    _person(hass, "james", "James")
    _person(hass, "sam", "Sam")
    await _add(hass, "A", owned_by=["person.james", "person.sam"])
    await _add(hass, "B", owned_by=["person.james"])
    state = hass.states.get(TOTAL)
    assert state.state == "2"
    assert state.attributes["by_owner"] == {"James": 2, "Sam": 1}


async def test_owner_unassigned(hass, entry):
    _person(hass, "james", "James")
    await _add(hass, "A", owned_by=["person.james"])
    assert _by_owner(hass) == {"James": 1}  # no Unassigned when 0
    await _add(hass, "B")
    await _add(hass, "C", owned_by=[])
    store = hass.data[DOMAIN][entry.entry_id]
    store.records["legacy"] = {"record_id": "legacy", "artist": "X", "album": "Y"}
    store.records["older"] = {"record_id": "older", "artist": "X", "album": "Z", "owned_by": None}
    hass.bus.async_fire(f"{DOMAIN}_data_updated")
    await hass.async_block_till_done()
    assert _by_owner(hass) == {"Unassigned": 4, "James": 1}


async def test_owner_wishlist_excluded(hass, entry):
    _person(hass, "james", "James")
    _person(hass, "sam", "Sam")
    await _add(hass, "A", owned_by=["person.james"])
    await _add(hass, "B", owned_by=["person.sam"], is_wishlist=True)
    await _add(hass, "C", is_wishlist=True)
    assert _by_owner(hass) == {"James": 1}


async def test_owner_sorted_by_count_highest_first(hass, entry):
    for object_id, name in [("a", "Ann"), ("b", "Ben"), ("c", "Cat")]:
        _person(hass, object_id, name)
    await _add(hass, "A", owned_by=["person.a"])
    await _add(hass, "B", owned_by=["person.b"])
    await _add(hass, "C", owned_by=["person.c"])
    await _add(hass, "D", owned_by=["person.c"])
    # Highest count first; ties keep first-seen order.
    assert list(_by_owner(hass).items()) == [("Cat", 2), ("Ann", 1), ("Ben", 1)]


async def test_owner_updates_on_edit_and_remove(hass, entry):
    _person(hass, "james", "James")
    _person(hass, "sam", "Sam")
    first = await _add(hass, "A", owned_by=["person.james"])
    await _add(hass, "B", owned_by=["person.sam"])
    await _call(hass, "update_record", {"record_id": first["record_id"], "owned_by": ["person.sam"]})
    assert _by_owner(hass) == {"Sam": 2}
    await _call(hass, "remove_record", {"record_id": first["record_id"]})
    assert _by_owner(hass) == {"Sam": 1}
