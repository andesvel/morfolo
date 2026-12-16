# Changelog

## [0.5.0](https://github.com/andesvel/morfolo/compare/core-v0.4.0...core-v0.5.0) (2026-12-16)


### Features

* **core:** support WEBP output in Safari ([7ed814f](https://github.com/andesvel/morfolo/commit/7ed814ff665e96e86231f025e22a091553c3f86a))
* **core:** support WEBP output in Safari and test in three browsers ([b1b5511](https://github.com/andesvel/morfolo/commit/b1b5511ed6f7ae72469f53f76d19174beea1e457))


### Bug Fixes

* **core:** keep cover art and drop video in audio files ([12bb3be](https://github.com/andesvel/morfolo/commit/12bb3be54c54295c6dae769a778bb334748280dc))
* **core:** keep cover art and drop video in audio files ([04d5f2b](https://github.com/andesvel/morfolo/commit/04d5f2b4c5c6c9ef1db8dcf9a91dac2e18dccdb6))

## [0.4.0](https://github.com/andesvel/morfolo/compare/core-v0.3.1...core-v0.4.0) (2026-12-16)


### ⚠ BREAKING CHANGES

* **core:** MP4 no longer takes `videoCodec: "libx265"`. Leave it out to get H.264.

### Bug Fixes

* **core:** remove H.265, which never finishes ([8ef5ad9](https://github.com/andesvel/morfolo/commit/8ef5ad9440a58c85fe614e3fc0d4ab8697dc14dd))

## [0.3.1](https://github.com/andesvel/morfolo/compare/core-v0.3.0...core-v0.3.1) (2026-12-15)


### Bug Fixes

* **core:** make WEBA output work ([061385f](https://github.com/andesvel/morfolo/commit/061385ff3026b531ad1ed962311e4daa626b3880))
* **core:** Opus, VP9 and WEBA conversions ([b53bb51](https://github.com/andesvel/morfolo/commit/b53bb511dba0b36d1b5c97e90f5b79f4b7758a10))
* **core:** Opus, VP9 and WEBA conversions, and engine recovery after a crash ([4594eb7](https://github.com/andesvel/morfolo/commit/4594eb7ef7127237a046507ee359a4245c93766d))
* **core:** reload the ffmpeg engine after it crashes ([013aab9](https://github.com/andesvel/morfolo/commit/013aab944018a359c0bef38b681486f5e2288c43))
* **core:** run ffmpeg on a 5 MiB stack so Opus and VP9 stop crashing ([b012a76](https://github.com/andesvel/morfolo/commit/b012a765b6f1719fa6dc9e67b7d62fc8163b8358))

## [0.3.0](https://github.com/andesvel/morfolo/compare/core-v0.2.0...core-v0.3.0) (2026-11-29)


### ⚠ BREAKING CHANGES

* **core:** ConvertParams is removed (use TargetParams, ParamsFor or AnyParams). qualityValue is now quality; audioQuality splits into vbrQuality (MP3) and vorbisQuality; video bitrate is videoBitrateKbps; vpxSpeed is speed; video targets no longer take audioCodec. Invalid params reject with INVALID_PARAMS instead of being ignored.

### Features

* **core:** type and validate params per output format ([8ed92a8](https://github.com/andesvel/morfolo/commit/8ed92a8b6b3ab635a450417f996d54d52affcf64))

## [0.2.0](https://github.com/andesvel/morfolo/compare/core-v0.1.0...core-v0.2.0) (2026-11-19)


### ⚠ BREAKING CHANGES

* **core:** ConversionError.code and the constructor's code parameter are typed as ConversionErrorCode instead of string.

### Features

* **core:** cancel conversions with an AbortSignal ([3c61d20](https://github.com/andesvel/morfolo/commit/3c61d204b2d495361b13dccfc35796b020f50554))
* **core:** configure the ffmpeg core's version and origin ([5101993](https://github.com/andesvel/morfolo/commit/510199348f13c61ec5d7e90eb6ec218629fbd2e5))
* **core:** type ConversionError codes and add INPUT_TOO_LARGE, ENGINE_LOAD_FAILED ([fb8bf4e](https://github.com/andesvel/morfolo/commit/fb8bf4e70537df0b55966587a6df2740fdc058aa))


### Bug Fixes

* **core:** download the ffmpeg core without @ffmpeg/util's toBlobURL ([a39f5a5](https://github.com/andesvel/morfolo/commit/a39f5a59fe0b26d772bf0b00b402f750084cda86))

## 0.1.0 (2026-10-30)


### Features

* **core:** add adapter registry ([34a2932](https://github.com/andesvel/morfolo/commit/34a29322369ec87c71a7f7ca901d06826d568343))
* **core:** add canvas and wasm adapter registries ([e515558](https://github.com/andesvel/morfolo/commit/e5155584f8fea7e1682edc49a3fe46f4f021a150))
* **core:** add conversion adapter interface ([06ebd59](https://github.com/andesvel/morfolo/commit/06ebd5902316cda28673eca7a84b67ecf46ff53f))
* **core:** add conversion types ([86b9eeb](https://github.com/andesvel/morfolo/commit/86b9eebbe48861ad7827af6688afd8102a35318c))
* **core:** add engine warm-up and status ([b98d2b0](https://github.com/andesvel/morfolo/commit/b98d2b078e5ab35c3e344920a82ed6a383479cd9))
* **core:** add format table and conversion catalog ([88e90ad](https://github.com/andesvel/morfolo/commit/88e90adf0ffa565afd4fbc3a544541ee589f8416))
* **core:** add load and progress hooks to adapter interface ([a85bf2e](https://github.com/andesvel/morfolo/commit/a85bf2eb41fb42817c2ee9afddfdac672796ff6a))
* **core:** add progress messages to worker protocol ([7b416cc](https://github.com/andesvel/morfolo/commit/7b416ccb692e1276274560e14a2589e9e099fba8))
* **core:** add worker message protocol ([f7a40db](https://github.com/andesvel/morfolo/commit/f7a40db859e8d9fa5ed71457fe093592f392bc2f))
* **core:** cache ffmpeg core and expose codec and image params ([a4362dd](https://github.com/andesvel/morfolo/commit/a4362ddc11b4938173045f1d6a15e662d415146d))
* **core:** dispatch wasm adapters on the main thread ([3ffb61f](https://github.com/andesvel/morfolo/commit/3ffb61f880739ffecce120951393c26bab94bbd2))
* **core:** export public conversion API ([1878363](https://github.com/andesvel/morfolo/commit/18783638ebce21ed2dc58632885674aa977c07d9))
* **core:** expose progress callback on convert ([ef77dfc](https://github.com/andesvel/morfolo/commit/ef77dfcf2cbecd35624016b06491cc1564f3cd58))
* **core:** implement canvas adapter for image conversion ([7e6cb0f](https://github.com/andesvel/morfolo/commit/7e6cb0fc7369a7256badc0068ff40bb13f161258))
* **core:** implement ffmpeg.wasm adapter ([08c3ef9](https://github.com/andesvel/morfolo/commit/08c3ef9a838f6e78f790f51428cfb4d1847070aa))
* **core:** post conversion jobs from the main thread ([b07ae51](https://github.com/andesvel/morfolo/commit/b07ae511bf44288ce2507d1892326efd9d7fa5b8))
* **core:** report conversion progress from the worker ([8779da1](https://github.com/andesvel/morfolo/commit/8779da1c871f566bd75968645327652a9af0efbf))
* **core:** run conversions inside a web worker ([36b0224](https://github.com/andesvel/morfolo/commit/36b0224759e9ae7ba54677c494216a44e199ccaf))
* **web:** landing, convert and settings views ([968ba2a](https://github.com/andesvel/morfolo/commit/968ba2a2ff642b32da4bda73e079888ef985b8d5))


### Bug Fixes

* **core:** drop first-frame-only gif from canvas adapter ([7d63649](https://github.com/andesvel/morfolo/commit/7d636497600e6be542eb973cd40842e53169a640))
* **core:** surface conversion failure details ([c80a2e1](https://github.com/andesvel/morfolo/commit/c80a2e1eb003c3034a257683015fb221b2d37e9d))


### Refactors

* **core:** align ffmpeg adapter with format table ([6a4cc7b](https://github.com/andesvel/morfolo/commit/6a4cc7bb822db0e44d7e1137ac6bb03de288e484))
* **core:** extract shared format and error helpers ([3489e91](https://github.com/andesvel/morfolo/commit/3489e9186dc05be405253efe9cd575d07de84579))


### Build

* **core:** make @morfolo/core publishable as 0.1.0 ([708d6e3](https://github.com/andesvel/morfolo/commit/708d6e338af6ae378e279c1583bbd28314ef4dd5))
* **core:** make @morfolo/core publishable as 0.1.0 ([c605dea](https://github.com/andesvel/morfolo/commit/c605dea7ae4fd0e55cdbf3d7895c1fe00289cc6f))
