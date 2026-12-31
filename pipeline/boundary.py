import shapefile,json,sys
from shapely.geometry import shape,mapping
r=shapefile.Reader(sys.argv[1])
g=[shape(s.shape.__geo_interface__) for s in r.iterShapeRecords() if s.record['STUSPS']=='NH'][0]
json.dump({"type":"Feature","properties":{},"geometry":mapping(g)},open(sys.argv[2]+'/nh.geojson','w'))
b=g.buffer(0.03).simplify(0.005)
json.dump({"type":"Feature","properties":{},"geometry":mapping(b)},open(sys.argv[2]+'/nh_buf.geojson','w'))
print(g.bounds,b.geom_type)
