# Sources of two parts of the Windows installer

The installer for Windows holds two plug-ins under the LGPL, StdUtils and Nsis7z. This licence asks for their source in the same place as the program, so it lies here and goes out with every release. Nothing of it is built into Subherd or run by it. [THIRD-PARTY.md](../../../THIRD-PARTY.md) has the licences.

| File | What it is |
|---|---|
| `StdUtils-1.14-sources.tar.gz` | The source of StdUtils 1.14, without three files |
| `Nsis7z-19.00-sources.tar.gz` | What Nsis7z adds to 7-Zip, without the finished plug-ins |
| `7z1900-src.7z` | The source of 7-Zip 19.00, which Nsis7z is made of. Unchanged |

To build Nsis7z, unpack 7-Zip, and then the folder `Contrib/nsis7z` of the plug-in over it. Its project file also names `IMyUnknown.h`, which 7-Zip 19.00 doesn't have and which no code there asks for.

Their SHA-256:

    c26b136d9570ea35499ac96937da6e187e2506747748ce945b3c1967267b0bbc  StdUtils-1.14-sources.tar.gz
    588193f33652db0c0262f21dd43adc0c56c7a10d671068f104d5a3ee82ff2a18  Nsis7z-19.00-sources.tar.gz
    9ba70a5e8485cf9061b30a2a84fe741de5aeb8dd271aab8889da0e9b3bf1868e  7z1900-src.7z

## What was left out

- **From StdUtils, `utils/Date.exe` and `utils/Zip.exe`:** finished programs of others, without their source. The author only used them to name and pack his own download.
- **From StdUtils, `lib/msvcrt_vc6.lib`:** by its name, a part of Microsoft's Visual C++ 6, and it is not certain that everybody may pass it on. Whoever builds the plug-in as its author did needs that file, from there or from the original.
- **From Nsis7z, the three `nsis7z.dll`:** the finished plug-ins. The one in the installer comes with electron-builder.

Everything else is as the authors packed it.

## Where the originals are

- StdUtils: `StdUtils.2018-10-27.sources.tbz2` from [its release 1.14](https://github.com/lordmulder/stdutils/releases/download/1.14/StdUtils.2018-10-27.sources.tbz2)
- Nsis7z: `Nsis7z_19.00.7z` from [its page](https://nsis.sourceforge.io/Nsis7z_plug-in). The plug-ins in it are, byte for byte, those that electron-builder brings.
- 7-Zip: `7z1900-src.7z` from [7-zip.org](https://www.7-zip.org/a/7z1900-src.7z)

Their SHA-256:

    c5e3b1a66219bc9564c2ccc1702691327eecf044ad33404ac268d725d22dca49  StdUtils.2018-10-27.sources.tbz2
    6f2f3730049926f40442ee0c8b7d3e3dee7ace544d82467ff8059ea3f4201c58  Nsis7z_19.00.7z
    9ba70a5e8485cf9061b30a2a84fe741de5aeb8dd271aab8889da0e9b3bf1868e  7z1900-src.7z

## How they were packed again

With bsdtar 3.5.3, as macOS has it, in the folder with the originals. It takes the files from one archive into the other, and unpacks and runs nothing:

    bsdtar --exclude '*/utils/Date.exe' --exclude '*/utils/Zip.exe' --exclude '*/lib/msvcrt_vc6.lib' --format ustar --options 'gzip:compression-level=9,gzip:!timestamp' -czf StdUtils-1.14-sources.tar.gz @StdUtils.2018-10-27.sources.tbz2
    bsdtar --exclude '*.dll' --format ustar --options 'gzip:compression-level=9,gzip:!timestamp' -czf Nsis7z-19.00-sources.tar.gz @Nsis7z_19.00.7z

The same version gives the same sums. With another one the packing can differ, but not the files in it.
