import os, zipfile, sys
stage=sys.argv[1]; out=sys.argv[2]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for base, dirs, files in os.walk(stage):
        dirs.sort(); files.sort()
        for name in files:
            p=os.path.join(base,name); rel=os.path.relpath(p,stage).replace(os.sep,"/")
            z.write(p, rel)
print("ZIP", out, os.path.getsize(out))
