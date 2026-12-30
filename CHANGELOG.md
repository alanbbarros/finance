# Changelog

## [0.5.0](https://github.com/alanbbarros/finance/compare/v0.4.0...v0.5.0) (2026-12-30)


### Novidades

* **dashboard:** confirm an overdue entry with the amount actually received or paid ([#96](https://github.com/alanbbarros/finance/issues/96)) ([de7dd1a](https://github.com/alanbbarros/finance/commit/de7dd1af0a0c6a70679ebad4b10465be3f8b38d0))


### Correções

* **backend:** survive a failing startup job and lock what must not change ([#103](https://github.com/alanbbarros/finance/issues/103)) ([4fbf845](https://github.com/alanbbarros/finance/commit/4fbf8454f6417fe99185b1ab8760f7c0276f64cb))
* **debts:** keep debt payments out of paid invoices and of the budget ([#102](https://github.com/alanbbarros/finance/issues/102)) ([e8f1a5b](https://github.com/alanbbarros/finance/commit/e8f1a5bcd74f15a7a6594f970ce655d1ac081fb6))
* **deps:** bump the minor-patch group across 1 directory with 3 updates ([#94](https://github.com/alanbbarros/finance/issues/94)) ([aa65311](https://github.com/alanbbarros/finance/commit/aa653112cbcf5132deeec47432f229a7bfa2dd36))
* **projection:** count card installments in every invoice they fall into ([#101](https://github.com/alanbbarros/finance/issues/101)) ([817c86f](https://github.com/alanbbarros/finance/commit/817c86f424077a4a70c72fc1601c8e319eb17e48))
* **recurring:** keep moved, skipped and adjusted occurrences ([#100](https://github.com/alanbbarros/finance/issues/100)) ([ed031cb](https://github.com/alanbbarros/finance/commit/ed031cbe8546c1614b007ea87753dc4bae329523))

## [0.4.0](https://github.com/alanbbarros/finance/compare/v0.3.1...v0.4.0) (2026-12-19)


### Novidades

* **backend:** ping Healthchecks.io when the daily jobs finish ([#80](https://github.com/alanbbarros/finance/issues/80)) ([c956c72](https://github.com/alanbbarros/finance/commit/c956c722a3f5382f5e09a1f8913d3c74722dabf9))
* **frontend:** report errors to Sentry without financial or personal data ([#82](https://github.com/alanbbarros/finance/issues/82)) ([f8d94cf](https://github.com/alanbbarros/finance/commit/f8d94cfc7a5a0b678dbdcb22c6696d0ddbbf3b88))
* **projection:** count overdue unconfirmed income as receivable and ask to confirm it ([#83](https://github.com/alanbbarros/finance/issues/83)) ([77f690d](https://github.com/alanbbarros/finance/commit/77f690de4b813672d62c09ab15d26b282e210da1))
* **projection:** move free-until-income and the 30/60/90-day projection to the backend ([#78](https://github.com/alanbbarros/finance/issues/78)) ([b876438](https://github.com/alanbbarros/finance/commit/b87643819dcfc5defd4ff7f75be4c89efb5af426))


### Correções

* **backend:** honor the purchase date on POST /cards/{id}/purchases ([#77](https://github.com/alanbbarros/finance/issues/77)) ([58ab4f6](https://github.com/alanbbarros/finance/commit/58ab4f6a889b8e136844dcb6e2f68c673c6b17eb))

## [0.3.1](https://github.com/alanbbarros/finance/compare/v0.3.0...v0.3.1) (2026-12-10)


### Correções

* **ci:** wait for the new instance when redeploying the same version ([#75](https://github.com/alanbbarros/finance/issues/75)) ([7336866](https://github.com/alanbbarros/finance/commit/73368664d10d5741fe3d0447e6dd8c36579a2381))

## [0.3.0](https://github.com/alanbbarros/finance/compare/v0.2.0...v0.3.0) (2026-12-10)


### Novidades

* **auth:** delete expired login sessions once a day ([#70](https://github.com/alanbbarros/finance/issues/70)) ([12966d6](https://github.com/alanbbarros/finance/commit/12966d6c16e313fb189f7f254a9498f68c61618e))
* **auth:** sign in with Google using the BFF pattern ([#60](https://github.com/alanbbarros/finance/issues/60)) ([cf405f9](https://github.com/alanbbarros/finance/commit/cf405f978eb6c9e6546a66a4bb9e7d720129709b))
* **backend:** report errors to Sentry without financial or personal data ([#68](https://github.com/alanbbarros/finance/issues/68)) ([15ccea7](https://github.com/alanbbarros/finance/commit/15ccea7081bba8ace9bd0918c32f1306eb84a334))


### Correções

* **deps:** bump org.springframework.boot:spring-boot-starter-parent ([8b87da6](https://github.com/alanbbarros/finance/commit/8b87da649b349889ffff34dea70b53c33787a16c))
* **deps:** bump org.springframework.boot:spring-boot-starter-parent from 4.0.6 to 4.2.0 in /backend in the minor-patch group across 1 directory ([#51](https://github.com/alanbbarros/finance/issues/51)) ([8b87da6](https://github.com/alanbbarros/finance/commit/8b87da649b349889ffff34dea70b53c33787a16c))
* **deps:** bump PostgreSQL JDBC driver to 42.7.12 ([#59](https://github.com/alanbbarros/finance/issues/59)) ([91b7fe4](https://github.com/alanbbarros/finance/commit/91b7fe4dc252ce134f80fca0459ab7aaa84584ca))
* **deps:** bump zone.js ([be2a674](https://github.com/alanbbarros/finance/commit/be2a67498480c5a022e6419cd1455b4c7644491e))
* **deps:** bump zone.js from 0.15.1 to 0.16.3 in /frontend in the minor-patch group across 1 directory ([#63](https://github.com/alanbbarros/finance/issues/63)) ([be2a674](https://github.com/alanbbarros/finance/commit/be2a67498480c5a022e6419cd1455b4c7644491e))
* **deps:** patch vulnerable npm dependencies ([#58](https://github.com/alanbbarros/finance/issues/58)) ([4b9f3a6](https://github.com/alanbbarros/finance/commit/4b9f3a6ba2d69fd24924532f8b98bff33de173a4))

## [0.2.0](https://github.com/alanbbarros/finance/compare/v0.1.0...v0.2.0) (2026-12-09)


### Novidades

* **build:** single production image tuned for 512 MB and 0.1 CPU ([#46](https://github.com/alanbbarros/finance/issues/46)) ([cd6cd7c](https://github.com/alanbbarros/finance/commit/cd6cd7cdde674a6b8c9f80a164f913c98944bc08))
* **config:** add production profile with JSON logs and database-free liveness ([#33](https://github.com/alanbbarros/finance/issues/33)) ([1926e7f](https://github.com/alanbbarros/finance/commit/1926e7f1c94c3f6859def68ec424a87c9f06a277))
* **db:** enforce one transaction per recurring rule and date ([#41](https://github.com/alanbbarros/finance/issues/41)) ([89a20a9](https://github.com/alanbbarros/finance/commit/89a20a93145e80ea21c19dfb2dab5c1ae71dc751))
* **time:** compute today in America/Sao_Paulo through an injected clock ([#39](https://github.com/alanbbarros/finance/issues/39)) ([9c05c53](https://github.com/alanbbarros/finance/commit/9c05c53aeadeec0cb311cb3b4ca738fbdaf4dcf2))
