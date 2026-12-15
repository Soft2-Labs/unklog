# Changelog

## [0.10.1](https://github.com/Soft2-Labs/unklog/compare/v0.10.0...v0.10.1) (2026-12-15)


### Bug Fixes

* build and sign the macOS executables on Linux ([208b774](https://github.com/Soft2-Labs/unklog/commit/208b7747736066ecc984ecdd3c09ed75c4211efa))

## [0.10.0](https://github.com/Soft2-Labs/unklog/compare/v0.9.0...v0.10.0) (2026-12-15)


### Features

* open file2pod on the focused container with F ([66339ce](https://github.com/Soft2-Labs/unklog/commit/66339cec79b7d595d00d8f869f0fb7bd96b1bb48))

## [0.9.0](https://github.com/Soft2-Labs/unklog/compare/v0.8.1...v0.9.0) (2026-12-15)


### Features

* add --once and -o json for scripts and CI ([9430a5f](https://github.com/Soft2-Labs/unklog/commit/9430a5f529f76d22d71320f57d77f9a32619d58b))
* open kdiag on the focused pod with D ([5528e08](https://github.com/Soft2-Labs/unklog/commit/5528e08d910c9b6ef4ed318bed7d581ce2b65ecc))

## [0.8.1](https://github.com/Soft2-Labs/unklog/compare/v0.8.0...v0.8.1) (2026-12-14)


### Miscellaneous Chores

* release 0.8.1 ([cb99f43](https://github.com/Soft2-Labs/unklog/commit/cb99f43b9a0f102bb7bdd62e5c71405164d8042a))

## [0.8.0](https://github.com/Soft2-Labs/unklog/compare/v0.7.0...v0.8.0) (2026-12-14)


### Features

* **rules:** diagnose why a pod stays Pending ([a673acd](https://github.com/Soft2-Labs/unklog/commit/a673acd1e7279125e1a608a7773806ece8b1c529))

## [0.7.0](https://github.com/Soft2-Labs/unklog/compare/v0.6.0...v0.7.0) (2026-12-11)


### Features

* **rules:** Java, PostgreSQL, MySQL/MariaDB, nginx and Apache rules ([6d61d90](https://github.com/Soft2-Labs/unklog/commit/6d61d903b2c07cc342cac3e63b12446eec2a5698))
* tab completion for pod names, and kubectl unk ([e2a4805](https://github.com/Soft2-Labs/unklog/commit/e2a480534d0610cfa59fe6bc9a046f9a6aa32735))


### Bug Fixes

* **rules:** reject patterns that are not strings ([4c94d01](https://github.com/Soft2-Labs/unklog/commit/4c94d019e4dde5a9f94bf9a1aa858e5e0de92dbb))

## [0.6.0](https://github.com/Soft2-Labs/unklog/compare/v0.5.0...v0.6.0) (2026-12-11)


### Features

* optional log colours (C) ([30c596d](https://github.com/Soft2-Labs/unklog/commit/30c596d503b65bb29a176c28d150a95d590daaa2))

## [0.5.0](https://github.com/Soft2-Labs/unklog/compare/v0.4.1...v0.5.0) (2026-12-11)


### Features

* give the pod picker spacing, dividers and a boxed header ([4693481](https://github.com/Soft2-Labs/unklog/commit/46934812b9314d1e4fb6a6f8539c718398cede69))
* scroll back through logs, workload pods as panels, rollout restart, scale and a Java NullPointerException rule ([76488e9](https://github.com/Soft2-Labs/unklog/commit/76488e90f6eb2523e94aa44650bde865f6843a42))
* show a spinner while connecting to the cluster ([b34b597](https://github.com/Soft2-Labs/unklog/commit/b34b59721452ef9ae3513a8ed4eb96cbf1ba5950))


### Bug Fixes

* expand ~ in --kubeconfig ([2267bfe](https://github.com/Soft2-Labs/unklog/commit/2267bfe9f148af072abf1b4fa08cebc029f4214d))
* read log timestamps with a timezone offset ([40cedbe](https://github.com/Soft2-Labs/unklog/commit/40cedbe082ec0e4bbaeb5b210e2b17a7afb25b14))
* **rules:** match error codes as whole words ([02f3c26](https://github.com/Soft2-Labs/unklog/commit/02f3c260f60c3ee4b7471eae5155bfb562d887e9))

## [0.4.1](https://github.com/Soft2-Labs/unklog/compare/v0.4.0...v0.4.1) (2026-12-10)


### Bug Fixes

* report a --rules directory that does not exist instead of ignoring it ([c5c6578](https://github.com/Soft2-Labs/unklog/commit/c5c6578b61847ba27c0119813403a097caf93191))

## [0.4.0](https://github.com/Soft2-Labs/unklog/compare/v0.3.3...v0.4.0) (2026-12-10)


### Features

* standalone executables for Linux, macOS and Windows ([209bfb9](https://github.com/Soft2-Labs/unklog/commit/209bfb987af2ace02a2549ad088009754b8d5634))

## [0.3.3](https://github.com/Soft2-Labs/unklog/compare/v0.3.2...v0.3.3) (2026-12-10)


### Bug Fixes

* show a note instead of the kubelet's message when a run's logs are gone ([724a433](https://github.com/Soft2-Labs/unklog/commit/724a4335b8d64d6a2d99c38ea85db2b24a314b7c))

## [0.3.2](https://github.com/Soft2-Labs/unklog/compare/v0.3.1...v0.3.2) (2026-12-10)


### Bug Fixes

* add search and link-preview metadata to the web page ([ad10e3c](https://github.com/Soft2-Labs/unklog/commit/ad10e3cdfbcfd16da55613c04fd2ab77eedeff5f))

## [0.3.1](https://github.com/Soft2-Labs/unklog/compare/v0.3.0...v0.3.1) (2026-12-10)


### Bug Fixes

* serve the page and package repositories from unklog.soft2.ai ([9e30593](https://github.com/Soft2-Labs/unklog/commit/9e30593c17658066451b2be50070265b5b5e633e))

## [0.3.0](https://github.com/Soft2-Labs/unklog/compare/v0.2.0...v0.3.0) (2026-12-10)


### Features

* add the unklog web page ([82bc64a](https://github.com/Soft2-Labs/unklog/commit/82bc64ab78fe8fa91bb7c7006d1591dfa695633e))

## [0.2.0](https://github.com/Soft2-Labs/unklog/compare/v0.1.1...v0.2.0) (2026-12-09)


### Features

* add .deb and .rpm packages with signed apt and rpm repositories ([44128dc](https://github.com/Soft2-Labs/unklog/commit/44128dc0b8a074878adc7b425359741fa2f75a40))

## [0.1.1](https://github.com/Soft2-Labs/unklog/compare/v0.1.0...v0.1.1) (2026-12-09)


### Bug Fixes

* show loading instead of 'pod not found' while pods load ([c6b30b8](https://github.com/Soft2-Labs/unklog/commit/c6b30b806ecf2feab7dbb31f1499a1eef31548d4))
