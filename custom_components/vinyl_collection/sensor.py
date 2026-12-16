"""Sensor platform for Vinyl Collection."""
from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity import DeviceInfo
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.components.sensor import SensorEntity

from .const import ATTR_GENRE, ATTR_IS_WISHLIST, ATTR_OWNED_BY, DOMAIN
from .store import VinylCollectionStore

UNKNOWN_GENRE = "Unknown"
UNASSIGNED_OWNER = "Unassigned"


async def async_setup_entry(
    hass: HomeAssistant,
    entry: ConfigEntry,
    async_add_entities: AddEntitiesCallback,
) -> None:
    """Set up the count sensors."""
    store: VinylCollectionStore = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([
        VinylCollectionCountSensor(hass, store, entry),
        VinylCollectionWishlistSensor(hass, store, entry),
        VinylCollectionNextBuySensor(hass, store, entry),
    ])


def _genre_breakdown(store: VinylCollectionStore, *, wishlist: bool) -> dict[str, int]:
    """Count records per genre, for either the collection or the wish list.

    Genres differing only in case or surrounding whitespace are merged and
    shown with the first-seen spelling. Records without a genre count as
    "Unknown". Genres are ordered by count, highest first; ties keep
    first-seen order.
    """
    counts: dict[str, int] = {}
    display: dict[str, str] = {}
    for record in store.records.values():
        if bool(record.get(ATTR_IS_WISHLIST)) != wishlist:
            continue
        genre = str(record.get(ATTR_GENRE) or "").strip() or UNKNOWN_GENRE
        key = genre.casefold()
        name = display.setdefault(key, genre)
        counts[name] = counts.get(name, 0) + 1
    return dict(sorted(counts.items(), key=lambda item: item[1], reverse=True))


def _owner_name(hass: HomeAssistant, owner_id: str) -> str:
    """Return the friendly name for an owner's person entity.

    Falls back to the ID without its ``person.`` prefix when the entity no
    longer exists or has no friendly name.
    """
    state = hass.states.get(owner_id)
    name = state.attributes.get("friendly_name") if state else None
    return str(name).strip() if name and str(name).strip() else owner_id.removeprefix("person.")


def _owner_breakdown(hass: HomeAssistant, store: VinylCollectionStore) -> dict[str, int]:
    """Count collection records per owner, keyed by the owner's friendly name.

    Wish list records are excluded. A record owned by several people counts
    once for each of them; owners sharing a friendly name are merged. Records
    with no owner count as "Unassigned". Owners are ordered by count, highest
    first; ties keep first-seen order.
    """
    counts: dict[str, int] = {}
    for record in store.records.values():
        if record.get(ATTR_IS_WISHLIST):
            continue
        owners = [str(o).strip() for o in record.get(ATTR_OWNED_BY) or []]
        names = {_owner_name(hass, o): None for o in owners if o}
        for name in names or (UNASSIGNED_OWNER,):
            counts[name] = counts.get(name, 0) + 1
    return dict(sorted(counts.items(), key=lambda item: item[1], reverse=True))


class _VinylSensorBase(SensorEntity):
    """Shared base for Vinyl Collection sensors."""

    _attr_icon = "mdi:album"
    _attr_native_unit_of_measurement = "records"
    _attr_should_poll = False
    _attr_has_entity_name = True

    def __init__(
        self, hass: HomeAssistant, store: VinylCollectionStore, entry: ConfigEntry
    ) -> None:
        self._hass = hass
        self._store = store
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.entry_id)},
            name=entry.title,
            manufacturer="Snow Monkey Lab",
            model="Vinyl Collection",
        )

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(
            self._hass.bus.async_listen(
                f"{DOMAIN}_data_updated", self._handle_data_updated
            )
        )

    @callback
    def _handle_data_updated(self, event) -> None:
        self.async_write_ha_state()


class VinylCollectionCountSensor(_VinylSensorBase):
    """Sensor reporting the total number of records in the collection."""

    _attr_name = "Total Records"

    def __init__(self, hass: HomeAssistant, store: VinylCollectionStore, entry: ConfigEntry) -> None:
        super().__init__(hass, store, entry)
        self._attr_unique_id = f"{entry.entry_id}_total_records"

    @property
    def native_value(self) -> int:
        return sum(1 for r in self._store.records.values() if not r.get("is_wishlist"))

    @property
    def extra_state_attributes(self) -> dict:
        return {
            "total_including_wishlist": self._store.count,
            "by_genre": _genre_breakdown(self._store, wishlist=False),
            "by_owner": _owner_breakdown(self._hass, self._store),
        }


class VinylCollectionWishlistSensor(_VinylSensorBase):
    """Sensor reporting the number of records on the wish list."""

    _attr_name = "Wish List"
    _attr_icon = "mdi:heart"

    def __init__(self, hass: HomeAssistant, store: VinylCollectionStore, entry: ConfigEntry) -> None:
        super().__init__(hass, store, entry)
        self._attr_unique_id = f"{entry.entry_id}_wishlist"

    @property
    def native_value(self) -> int:
        return sum(1 for r in self._store.records.values() if r.get("is_wishlist"))

    @property
    def extra_state_attributes(self) -> dict:
        return {"by_genre": _genre_breakdown(self._store, wishlist=True)}


class VinylCollectionNextBuySensor(_VinylSensorBase):
    """Sensor reporting the number of records flagged as next buy."""

    _attr_name = "Next Buy"
    _attr_icon = "mdi:cart"

    def __init__(self, hass: HomeAssistant, store: VinylCollectionStore, entry: ConfigEntry) -> None:
        super().__init__(hass, store, entry)
        self._attr_unique_id = f"{entry.entry_id}_next_buy"

    @property
    def native_value(self) -> int:
        return sum(1 for r in self._store.records.values() if r.get("is_next_buy"))
