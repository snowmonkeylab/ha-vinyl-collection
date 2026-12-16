"""Constants for the Vinyl Collection integration."""

DOMAIN = "vinyl_collection"
STORAGE_KEY = "vinyl_collection_records"
STORAGE_VERSION = 1

CONF_NAME = "name"
CONF_DISCOGS_TOKEN = "discogs_token"
CONF_DISCOGS_ENABLED = "discogs_enabled"
CONF_SPOTIFY_ENABLED = "spotify_enabled"
DEFAULT_NAME = "Vinyl Collection"

DISCOGS_USER_AGENT = "ha-vinyl-collection/1.0 +https://github.com/snowmonkeylab/ha-vinyl-collection"
DISCOGS_IDENTITY_URL = "https://api.discogs.com/oauth/identity"

# Service names
SERVICE_ADD_RECORD = "add_record"
SERVICE_REMOVE_RECORD = "remove_record"
SERVICE_UPDATE_RECORD = "update_record"
SERVICE_SEARCH = "search"
SERVICE_LOOKUP_DISCOGS = "lookup_discogs"
SERVICE_GET_DISCOGS_TRACKS = "get_discogs_tracks"
SERVICE_RECOVER_DISCOGS_TRACKS = "recover_discogs_tracks"
SERVICE_LINK_DISCOGS_RELEASE = "link_discogs_release"
SERVICE_GET_CONFIG = "get_config"
SERVICE_IMPORT_DISCOGS_COLLECTION = "import_discogs_collection"

# Record fields
ATTR_RECORD_ID = "record_id"
ATTR_ARTIST = "artist"
ATTR_ALBUM = "album"
ATTR_YEAR = "year"
ATTR_GENRE = "genre"
ATTR_LABEL = "label"
ATTR_CATALOG_NUMBER = "catalog_number"
ATTR_RATING = "rating"
ATTR_DISCOGS_ID = "discogs_id"
ATTR_DISCOGS_RESOURCE_TYPE = "discogs_resource_type"
ATTR_TRACKS = "tracks"
ATTR_COVER_URL = "cover_url"
ATTR_SPOTIFY_URI = "spotify_uri"
ATTR_IS_WISHLIST = "is_wishlist"
ATTR_IS_NEXT_BUY = "is_next_buy"
ATTR_OWNED_BY = "owned_by"
ATTR_QUERY = "query"

EVENT_RECORD_ADDED = f"{DOMAIN}_record_added"
EVENT_RECORD_REMOVED = f"{DOMAIN}_record_removed"
EVENT_RECORD_UPDATED = f"{DOMAIN}_record_updated"
