"""Migration duman testi için ön işlemci.

Gömülü PostgreSQL'de pgvector/pgmq yok. sed ile satır bazlı filtrelemek yanlış:
`create index ... using ivfflat ...` ifadesi birden çok satıra yayılır ve
yarısını yorumlamak söz dizimi hatası üretir. Bu yüzden noktalı virgülle
ayrılmış İFADE bazında çalışıyoruz.

Atlanan her ifade çıktıda yorum olarak işaretlenir; ne test edilmediği
görünür kalsın.
"""
import re
import sys

SKIP_PATTERNS = [
    re.compile(r"using\s+ivfflat", re.I),
    re.compile(r"create\s+extension.*\bvector\b", re.I),
    re.compile(r"create\s+extension.*\bpgmq\b", re.I),
]

source = sys.stdin.read()

# Basit ifade bölme: $$ ... $$ gövdelerini koru.
parts = re.split(r"(\$\$.*?\$\$)", source, flags=re.S)
statements = []
for index, part in enumerate(parts):
    if index % 2 == 1:  # $$ gövdesi
        statements.append(part)
    else:
        statements.append(part)
joined = "".join(statements)

out = []
buffer = ""
in_dollar = False
for chunk in re.split(r"(\$\$)", joined):
    if chunk == "$$":
        in_dollar = not in_dollar
        buffer += chunk
        continue
    if in_dollar:
        buffer += chunk
        continue
    pieces = chunk.split(";")
    for piece in pieces[:-1]:
        buffer += piece + ";"
        out.append(buffer)
        buffer = ""
    buffer += pieces[-1]
out.append(buffer)

result = []
skipped = 0
for statement in out:
    if any(p.search(statement) for p in SKIP_PATTERNS):
        skipped += 1
        first = statement.strip().splitlines()[0][:70] if statement.strip() else ""
        result.append(f"-- [vekil] ortamda olmayan eklenti/indeks atlandı: {first}")
    else:
        result.append(statement)

# vector(1536) tip başvurusu domain vekiline düşürülür.
text = "".join(result)
text = re.sub(r"extensions\.vector\(\d+\)", "extensions.vector", text)

sys.stdout.write(text)
if skipped:
    print(f"-- [vekil] toplam {skipped} ifade atlandı", file=sys.stderr)
