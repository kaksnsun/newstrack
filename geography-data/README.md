# Offline place index

Newstrack reads `places.json` locally. This snapshot contains 239 countries and territories, 4,577 administrative regions and 31,731 populated places.

## Sources

- [GeoNames](https://www.geonames.org/) provides [cities15000.zip](https://download.geonames.org/export/dump/cities15000.zip) and [admin1CodesASCII.txt](https://download.geonames.org/export/dump/admin1CodesASCII.txt) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the [source documentation](https://download.geonames.org/export/dump/readme.txt). Retain credit, license and modification details when redistributing the data.
- [Natural Earth 5.1.2](https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2/10m_cultural) supplies 1:10m administrative areas, label positions and English and Chinese names for countries, regions and places. Natural Earth data is [public domain](https://www.naturalearthdata.com/about/terms-of-use/).

The build selects populated places and administrative centers, then joins them to Natural Earth by country code, GeoNames ID or region name within a country. It simplifies some country and territory names, adds Chinese names for Doral and parts of New York City, and normalizes fields, precision and ordering.

## Format

Each row contains `[level, countryCode, en, labelZh, lon, lat, population, regionName]`.

- Levels are `country`, `region` and `city`. Two-letter codes include XK. The sources group territories differently, so a city may lack a separate country record.
- English names fall back to local names. Chinese labels prefer Natural Earth names and may use GeoNames aliases in other scripts or languages. Missing labels are empty strings.
- Longitude precedes latitude. Regional and country points are label positions. They do not establish an exact event location. Populations are estimates, with zero for unknown values. Place names can repeat.
- For cities, the region name links to the English region name within the same country code when available.

## Rebuild

Run `python3 build.py` from this directory using the Python standard library. To reuse downloaded files, run `python3 build.py --sources /path/to/sources`. Missing files are downloaded automatically. The script lists all source names and URLs in `SOURCES`. GeoNames updates can change counts and coordinates.
