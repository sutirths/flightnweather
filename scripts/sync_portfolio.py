"""Copy this explorer into an existing portfolio checkout; never pushes/deploys."""
from pathlib import Path
import argparse
import shutil

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("portfolio", type=Path)
args = parser.parse_args()
source = Path(__file__).resolve().parents[1]
target = args.portfolio.resolve()
if not (target / "dist/index.html").is_file():
    parser.error("Choose the existing portfolio directory")
paths = ["api/flight-weather.mjs", "tests/flight-weather.test.mjs"]
for directory in ["dist/flight-weather", "lib/flight-weather"]:
    paths.extend(str(p.relative_to(source)) for p in (source / directory).iterdir() if p.is_file())
for relative in paths:
    destination = target / relative
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source / relative, destination)
print(f"Copied {len(paths)} files into {target}. Run npm run check and npm test; review, commit and push the portfolio to publish.")
