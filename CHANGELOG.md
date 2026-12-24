# Changelog

## [1.10.6](https://github.com/mysqljs/sql-escaper/compare/v1.10.5...v1.10.6) (2026-12-24)


### Bug Fixes

* read '--' before a delete character as a line comment ([8eeb1d7](https://github.com/mysqljs/sql-escaper/commit/8eeb1d7b384de94d650168d244518d9230547b24))
* read `--` before a delete character as a line comment ([#183](https://github.com/mysqljs/sql-escaper/issues/183)) ([8eeb1d7](https://github.com/mysqljs/sql-escaper/commit/8eeb1d7b384de94d650168d244518d9230547b24))

## [1.10.5](https://github.com/mysqljs/sql-escaper/compare/v1.10.4...v1.10.5) (2026-12-12)


### Bug Fixes

* **security:** write Buffers and Uint8Arrays from their own bytes ([#155](https://github.com/mysqljs/sql-escaper/issues/155)) ([979ab38](https://github.com/mysqljs/sql-escaper/commit/979ab382c47973747987bf3a15e36aca90d9eb9c))
* write Buffers and Uint8Arrays from their own bytes ([979ab38](https://github.com/mysqljs/sql-escaper/commit/979ab382c47973747987bf3a15e36aca90d9eb9c))

## [1.10.4](https://github.com/mysqljs/sql-escaper/compare/v1.10.3...v1.10.4) (2026-12-12)


### Bug Fixes

* **security:** write Buffers from their bytes and read Temporal text once ([#152](https://github.com/mysqljs/sql-escaper/issues/152)) ([87bcf28](https://github.com/mysqljs/sql-escaper/commit/87bcf28454b201cc2977fe916fcad7bacac21dd0))

## [1.10.3](https://github.com/mysqljs/sql-escaper/compare/v1.10.2...v1.10.3) (2026-12-03)


### Bug Fixes

* **security:** read reversed executable comments as MariaDB 13.0 does ([#130](https://github.com/mysqljs/sql-escaper/issues/130)) ([74b822c](https://github.com/mysqljs/sql-escaper/commit/74b822ce9d1f3047d56d1a082418dacce27c7910))

## [1.10.2](https://github.com/mysqljs/sql-escaper/compare/v1.10.1...v1.10.2) (2026-12-01)


### Bug Fixes

* convert named placeholders as the declared mode reads a string ending in a backslash ([#115](https://github.com/mysqljs/sql-escaper/issues/115)) ([721dff9](https://github.com/mysqljs/sql-escaper/commit/721dff9823b08df63e5dbd61d675bb5ca9b0b79b))
* keep a string ending in a backslash from hiding placeholders that `*/*` exposes ([#111](https://github.com/mysqljs/sql-escaper/issues/111)) ([56b2191](https://github.com/mysqljs/sql-escaper/commit/56b21914b73370c92a274d05a6ab4a9d4be2b41e))
* read a form feed or vertical tab in a `SET` clause as whitespace ([#109](https://github.com/mysqljs/sql-escaper/issues/109)) ([aa1b7c9](https://github.com/mysqljs/sql-escaper/commit/aa1b7c92bbc95da6e230a544f3a422e03ec87bfb))

## [1.10.1](https://github.com/mysqljs/sql-escaper/compare/v1.10.0...v1.10.1) (2026-11-30)


### Bug Fixes

* read MariaDB executable comments as SQL ([#97](https://github.com/mysqljs/sql-escaper/issues/97)) ([c324a06](https://github.com/mysqljs/sql-escaper/commit/c324a06f4f1b6849118f94012551e12d15154085))
* **security:** keep values from escaping executable comments ([#94](https://github.com/mysqljs/sql-escaper/issues/94)) ([77ae91c](https://github.com/mysqljs/sql-escaper/commit/77ae91ca2917e4253ebac572549690a86083f654))
* **security:** keep values from escaping nested executable comments ([#98](https://github.com/mysqljs/sql-escaper/issues/98)) ([517851d](https://github.com/mysqljs/sql-escaper/commit/517851da1daf247940d9e9646d61ec11fc78d135))
* **security:** reject placeholders that a hidden comment end exposes ([#100](https://github.com/mysqljs/sql-escaper/issues/100)) ([d313f88](https://github.com/mysqljs/sql-escaper/commit/d313f88ecaa171cab7175a62971d304cd6c2f4fc))
* **security:** stop values from forming comments with the query around them ([#96](https://github.com/mysqljs/sql-escaper/issues/96)) ([0075236](https://github.com/mysqljs/sql-escaper/commit/0075236c2e0c78760a963fc466888ded9fa288fe))
* stop reading a Temporal value as a mark of `expand` ([#99](https://github.com/mysqljs/sql-escaper/issues/99)) ([820b589](https://github.com/mysqljs/sql-escaper/commit/820b5893fa53cec54b252ddd42f2160b7504fbc2))
* throw for a Date where format expects an assignment list ([#101](https://github.com/mysqljs/sql-escaper/issues/101)) ([a1e24b8](https://github.com/mysqljs/sql-escaper/commit/a1e24b8fd20ceea7f5a960504dff03484ef43375))
* throw when `expand` is given a Temporal value ([#102](https://github.com/mysqljs/sql-escaper/issues/102)) ([15bb913](https://github.com/mysqljs/sql-escaper/commit/15bb913a18e97f819c46fe7184718b91bba6571c))

## [1.10.0](https://github.com/mysqljs/sql-escaper/compare/v1.9.1...v1.10.0) (2026-11-19)


### Features

* tell whether a value is marked by `expand` ([#89](https://github.com/mysqljs/sql-escaper/issues/89)) ([0c6a42d](https://github.com/mysqljs/sql-escaper/commit/0c6a42d300ffe9596173120e0f6b956b15576c98))
* turn named placeholders into positional ones ([#91](https://github.com/mysqljs/sql-escaper/issues/91)) ([82a7e02](https://github.com/mysqljs/sql-escaper/commit/82a7e027cd80b9006d39ce2c069ca9f7b716cf5c))


### Bug Fixes

* return the SQL as written when values are an empty array ([#90](https://github.com/mysqljs/sql-escaper/issues/90)) ([57af42a](https://github.com/mysqljs/sql-escaper/commit/57af42ad9d1ccfe5cb310106480a584c23f32465))
* throw when an object has no column to set ([#87](https://github.com/mysqljs/sql-escaper/issues/87)) ([c1959d5](https://github.com/mysqljs/sql-escaper/commit/c1959d562ec4814548010b31d4fb335f134818b8))

## [1.9.1](https://github.com/mysqljs/sql-escaper/compare/v1.9.0...v1.9.1) (2026-11-18)


### Bug Fixes

* make `noBackslashEscapes` escaping hold in either SQL mode ([#83](https://github.com/mysqljs/sql-escaper/issues/83)) ([99dedb3](https://github.com/mysqljs/sql-escaper/commit/99dedb3c269392400eb8e24f4b92dbbf9a816aa7))

## [1.9.0](https://github.com/mysqljs/sql-escaper/compare/v1.8.0...v1.9.0) (2026-11-17)


### Features

* limit an expanded object to the columns the code allows ([#81](https://github.com/mysqljs/sql-escaper/issues/81)) ([3c80d1c](https://github.com/mysqljs/sql-escaper/commit/3c80d1c2b8102075048a059efa3a9106dd413518))

## [1.8.0](https://github.com/mysqljs/sql-escaper/compare/v1.7.0...v1.8.0) (2026-11-17)


### Features

* let `toSqlString` values escape with the caller's SQL mode ([#80](https://github.com/mysqljs/sql-escaper/issues/80)) ([003ec69](https://github.com/mysqljs/sql-escaper/commit/003ec6917b7d30b1472b445c28c348c98b97d7f5))
* support the `NO_BACKSLASH_ESCAPES` SQL mode ([#77](https://github.com/mysqljs/sql-escaper/issues/77)) ([4fb5876](https://github.com/mysqljs/sql-escaper/commit/4fb58767021d0ec5a8b7c3d370b037ce79c277cd))

## [1.7.0](https://github.com/mysqljs/sql-escaper/compare/v1.6.0...v1.7.0) (2026-11-16)


### Features

* expand an object marked in placeholders ([#74](https://github.com/mysqljs/sql-escaper/issues/74)) ([9d65f3e](https://github.com/mysqljs/sql-escaper/commit/9d65f3e584f402c35aff311c4ed173783d33107b))

## [1.6.0](https://github.com/mysqljs/sql-escaper/compare/v1.5.2...v1.6.0) (2026-11-14)


### Features

* **format:** support the `ANSI_QUOTES` SQL mode ([#69](https://github.com/mysqljs/sql-escaper/issues/69)) ([82e95ec](https://github.com/mysqljs/sql-escaper/commit/82e95eca6963c116d5bcfb6de5b1e223662a19f3))

## [1.5.2](https://github.com/mysqljs/sql-escaper/compare/v1.5.1...v1.5.2) (2026-09-14)


### Bug Fixes

* ensure Node.js 12 compatibility ([#52](https://github.com/mysqljs/sql-escaper/issues/52)) ([8b830c7](https://github.com/mysqljs/sql-escaper/commit/8b830c785521d42813736441e92c31556dd28a30))

## [1.5.1](https://github.com/mysqljs/sql-escaper/compare/v1.5.0...v1.5.1) (2026-07-12)


### Bug Fixes

* make `TemporalValue` self-contained ([#49](https://github.com/mysqljs/sql-escaper/issues/49)) ([f655fe1](https://github.com/mysqljs/sql-escaper/commit/f655fe1392014e4745954a48549e18e2d31e3355))

## [1.5.0](https://github.com/mysqljs/sql-escaper/compare/v1.4.0...v1.5.0) (2026-07-12)


### Features

* add Temporal support to escape ([#42](https://github.com/mysqljs/sql-escaper/issues/42)) ([5ea3a69](https://github.com/mysqljs/sql-escaper/commit/5ea3a695ca68c53d3a5295032596ba8fd9ea6893))

## [1.4.0](https://github.com/mysqljs/sql-escaper/compare/v1.3.3...v1.4.0) (2026-07-07)


### Features

* add Set and Map support to `?` placeholder expansion ([#27](https://github.com/mysqljs/sql-escaper/issues/27)) ([a1dc888](https://github.com/mysqljs/sql-escaper/commit/a1dc8887d681cf54996cf93bf67e3a6091d591b8))


### Bug Fixes

* expand `SET ?` in multi-statement queries ([#34](https://github.com/mysqljs/sql-escaper/issues/34)) ([4638497](https://github.com/mysqljs/sql-escaper/commit/463849732da739decd1e05090592b42bcf0f9643))
* extend SQL parsing to expand objects across `SET` assignment lists ([#37](https://github.com/mysqljs/sql-escaper/issues/37)) ([adaf338](https://github.com/mysqljs/sql-escaper/commit/adaf3381cd053fe5b195930097bc5feefd2b5a0b))
* substitute placeholders near non-comment `--` and executable comments ([#31](https://github.com/mysqljs/sql-escaper/issues/31)) ([bcc11a2](https://github.com/mysqljs/sql-escaper/commit/bcc11a226861e5a1b1b5a930d6187c62c3cf27a4))


### Performance Improvements

* scan `SET` clauses per-token instead of per-char ([#38](https://github.com/mysqljs/sql-escaper/issues/38)) ([f953b9c](https://github.com/mysqljs/sql-escaper/commit/f953b9c206cff4e34312fd38b12936f6c1178315))

## [1.3.3](https://github.com/mysqljs/sql-escaper/compare/v1.3.2...v1.3.3) (2026-02-16)


### Bug Fixes

* distinguish delimiters in queries from SQL comments ([#22](https://github.com/mysqljs/sql-escaper/issues/22)) ([5a11707](https://github.com/mysqljs/sql-escaper/commit/5a11707d212f05b69e707e8b9aa45e7bff00f403))

## [1.3.2](https://github.com/mysqljs/sql-escaper/compare/v1.3.1...v1.3.2) (2026-02-12)


### Bug Fixes

* expand object params after `ON DUPLICATE KEY UPDATE` preceded by `SET` ([#19](https://github.com/mysqljs/sql-escaper/issues/19)) ([a0b2473](https://github.com/mysqljs/sql-escaper/commit/a0b2473461ef3f893700fb0b1ff4df400ca5dcd5))

## [1.3.1](https://github.com/mysqljs/sql-escaper/compare/v1.3.0...v1.3.1) (2026-02-10)


### Bug Fixes

* ensure correct behavior for `Falsy` params ([#16](https://github.com/mysqljs/sql-escaper/issues/16)) ([d435edb](https://github.com/mysqljs/sql-escaper/commit/d435edb3dfa709c01cbfc101a0ece3663efaf60d))

## [1.3.0](https://github.com/mysqljs/sql-escaper/compare/v1.2.0...v1.3.0) (2026-02-10)


### Features

* migrate project to `mysqljs` organization ([#13](https://github.com/mysqljs/sql-escaper/issues/13)) ([afbf314](https://github.com/mysqljs/sql-escaper/commit/afbf31455a45eb8c02c665ce045e9625cfd01b74))

## [1.2.0](https://github.com/mysqljs/sql-escaper/compare/v1.1.2...v1.2.0) (2026-02-05)


### Features

* add support for `BigInt` ([#11](https://github.com/mysqljs/sql-escaper/issues/11)) ([b07edbe](https://github.com/mysqljs/sql-escaper/commit/b07edbe36cc0cf8ef08ff1f1547126470fd4dd17))
* add support for `Uint8Array` ([#9](https://github.com/mysqljs/sql-escaper/issues/9)) ([84d859b](https://github.com/mysqljs/sql-escaper/commit/84d859bbc1bedbbfe81c2aa071684d55614e5e22))


### Bug Fixes

* preserve `JSON` path expressions ([#12](https://github.com/mysqljs/sql-escaper/issues/12)) ([f580956](https://github.com/mysqljs/sql-escaper/commit/f580956767c8edd45b7e95ffce3dec795722c0be))

## [1.1.2](https://github.com/mysqljs/sql-escaper/compare/v1.1.1...v1.1.2) (2026-02-05)


### Bug Fixes

* limit object expansion to immediate placeholder ([#7](https://github.com/mysqljs/sql-escaper/issues/7)) ([7ac70f3](https://github.com/mysqljs/sql-escaper/commit/7ac70f3c33da09680c37d6fc0445a6368c012bb6))

## [1.1.1](https://github.com/mysqljs/sql-escaper/compare/v1.1.0...v1.1.1) (2026-02-05)


### Bug Fixes

* prevent object expansion in placeholders after `SET` clause ([#5](https://github.com/mysqljs/sql-escaper/issues/5)) ([557bd7f](https://github.com/mysqljs/sql-escaper/commit/557bd7fe17b92dc2b36235721ee4f45afa3101b4))

## [1.1.0](https://github.com/mysqljs/sql-escaper/compare/v1.0.0...v1.1.0) (2026-02-05)


### Features

* use an AST-based approach to map keywords ([#3](https://github.com/mysqljs/sql-escaper/issues/3)) ([f7cde0a](https://github.com/mysqljs/sql-escaper/commit/f7cde0a445bf1e0d3a4c681f195551247ce9673d))

## 1.0.0 (2026-02-04)


### Features

* SQL Escaper's birth ([139eb60](https://github.com/mysqljs/sql-escaper/commit/139eb6036180e214794e24526214f5e76f346c28))
