# Kexing Science Park — public sources

- Geometry: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
  ODbL 1.0. The packaged WGS84 extract is derived from Overpass, with source
  way IDs and the snapshot timestamp in `campus.json`. The mapped
  [commercial land parcel](https://www.openstreetmap.org/way/435010330) is
  not a legal or survey boundary.
- Campus identity, location and the operator's total of 14 buildings:
  [Kexing Service](https://www.kexingservice.com/Project/Detail/6939).
  [Shenzhen Government](https://www.sz.gov.cn/szzt2010/yhyshj/zdyq/nsq/content/post_10879394.html)
  corroborates the campus. Neither source supplies an as-built model.
- The six named OSM outlines do not describe 14 separate towers. Several
  footprints aggregate multiple units. Do not treat a level count as a
  verified floor directory. OSM height tags are not certified elevations.
  Other heights, road widths, grade and facade appearance are illustrative.
- The interior demo is authored for this lab in an independent local
  coordinate frame. It is not located inside, or attached to, any real
  building. No private geometry, tenant data or photographs are bundled.

To rebuild the extract, run these small queries against a public Overpass
endpoint (return JSON via `data=...`), then feed the responses to the packer:

```text
[out:json][timeout:10];(way[building](22.5491,113.9367,22.5533,113.9410);nwr[name~"科兴科学园"](22.5491,113.9367,22.5533,113.9410););out geom;
[out:json][timeout:10][bbox:22.5491,113.9367,22.5533,113.9410];(way[landuse~"^(grass|recreation_ground)$"];way[leisure~"^(garden|park)$"];way[natural~"^(water|wood)$"];way[amenity=parking];way["building:part"];node[entrance];);out geom;
[out:json][timeout:9];(way[highway=primary](22.5494,113.9367,22.5527,113.9410);way[highway=tertiary](22.5494,113.9367,22.5527,113.9410);way[highway=secondary](22.5494,113.9367,22.5527,113.9410););out geom;
[out:json][timeout:9][bbox:22.54965,113.9372,22.5525,113.9402];(way[highway=footway];way[highway=pedestrian];way[highway=service];);out geom;
```

```sh
python3 scripts/kexing/extract_osm.py buildings.json land.json roads.json paths.json --out public/kexing/campus.json
```
