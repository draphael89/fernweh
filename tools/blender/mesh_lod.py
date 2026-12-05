"""Attribute-aware reduction using the meshoptimizer library bundled with Blender."""
import ctypes as ct
import ctypes.util
from pathlib import Path

import bpy


def simplifier():
    executable = Path(bpy.app.binary_path)
    folders = [executable.parent.parent / "Resources" / "lib", executable.parent / "lib", executable.parent]
    names = ["libmeshoptimizer.dylib", "libmeshoptimizer.so", "meshoptimizer.dll"]
    path = next((d / n for d in folders for n in names if (d / n).is_file()), None)
    path = path or ct.util.find_library("meshoptimizer")
    if not path:
        raise RuntimeError("Install meshoptimizer or use a Blender distribution that includes it")
    simplify = ct.CDLL(str(path)).meshopt_simplifyWithAttributes
    p, size = ct.c_void_p, ct.c_size_t
    simplify.argtypes = [p, p, size, p, size, size, p, size, p, size, p, size, ct.c_float, ct.c_uint, p]
    simplify.restype = size
    return simplify
