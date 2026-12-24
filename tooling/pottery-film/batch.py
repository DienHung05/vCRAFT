"""Renders many clips in one Blender process, so the GPU kernels are compiled once.

    blender -b -P batch.py -- jobs.txt      # one line of render.py arguments per clip
"""

import os
import runpy
import sys

here = os.path.dirname(os.path.abspath(__file__))
jobs = [j.split() for j in open(sys.argv[sys.argv.index('--') + 1]).read().splitlines() if j.strip()]
for job in jobs:
    sys.argv = ['render.py', '--', *job]
    runpy.run_path(os.path.join(here, 'render.py'))
    print('CLIP DONE', *job, flush=True)
