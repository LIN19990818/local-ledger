# 小林记账 APK 本地构建；复用已安装工具链，不下载、不运行 prebuild。
# 用法: powershell -ExecutionPolicy Bypass -File build-apk.ps1 [-CheckOnly]
[CmdletBinding()]
param([switch]$CheckOnly, [switch]$RerunTasks, [ValidateSet('armeabi-v7a,arm64-v8a','x86_64')][string]$Architectures = 'armeabi-v7a,arm64-v8a')

$ErrorActionPreference = 'Stop'
$projectDir = [IO.Path]::GetFullPath($PSScriptRoot)
$sdkDir = 'D:\Android\Sdk'
$jdkDir = 'D:\Android\jdk-17.0.20.1+1'
$androidDir = Join-Path $projectDir 'android'
$releasesDir = Join-Path $projectDir 'releases'
$tempDir = Join-Path $projectDir '.gradle-tmp'

# 此脚本只可在 Codex 独立副本运行，防止误从原项目调用。
if ($projectDir -match '(?i)^D:\\trae(?:\\|$)') {
    throw '请在 Codex 独立副本中构建。原项目保持只读。'
}
foreach ($required in @(
    "$jdkDir\bin\java.exe", "$sdkDir\platform-tools\adb.exe",
    "$sdkDir\build-tools\36.0.0\apksigner.bat", "$sdkDir\platforms\android-36\android.jar",
    "$sdkDir\ndk\27.1.12297006\source.properties", "$sdkDir\cmake\3.22.1\bin\cmake.exe",
    "$androidDir\gradlew.bat", "$androidDir\app\debug.keystore", "$projectDir\node_modules\expo\package.json"
)) {
    if (-not (Test-Path -LiteralPath $required)) { throw "缺少现有构建组件: $required。请单独补齐；脚本不会下载工具链。" }
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw '未找到 Node.js。' }

$appJson = Get-Content -LiteralPath (Join-Path $projectDir 'app.json') -Raw | ConvertFrom-Json
$version = $appJson.expo.version
$versionCode = [int]$appJson.expo.android.versionCode
$appGradle = Get-Content -LiteralPath (Join-Path $androidDir 'app/build.gradle') -Raw
# 保留继承脚本的版本一致性意图，避免构建时改写 Expo 管理文件。
if ($appGradle -notmatch ('versionName\s+"' + [regex]::Escape($version) + '"') -or
    $appGradle -notmatch ("versionCode\s+" + $versionCode + '\b')) {
    throw 'app.json 与 android/app/build.gradle 版本不一致；请先显式同步版本后构建。'
}
foreach ($config in @('local.properties', 'gradle.properties')) {
    if ((Get-Content -LiteralPath (Join-Path $androidDir $config) -Raw) -match '(?i)D:[/\\]+trae') {
        throw "$config 仍引用原项目，禁止构建。"
    }
}
Write-Host "项目: $projectDir"
Write-Host "JDK: $jdkDir / SDK: $sdkDir"
Write-Host "版本: $version ($versionCode) / APK 输出: $releasesDir"
if ($CheckOnly) {
    & "$jdkDir\bin\java.exe" -version
    if ($LASTEXITCODE -ne 0) { throw 'JDK 自检失败。' }
    Write-Host '路径和组件自检通过；未构建、未修改配置、未安装设备。'
    return
}

$savedEnvironment = @{}
$asciiJunction = $null
$ownsAsciiJunction = $false
$nativeScratch = $null
foreach ($key in @('JAVA_HOME','ANDROID_HOME','ANDROID_SDK_ROOT','PATH','TEMP','TMP','NODE_ENV','NODE_OPTIONS','XIAOLIN_PHYSICAL_PROJECT','XIAOLIN_ASCII_PROJECT','XIAOLIN_NATIVE_OUTPUT','XIAOLIN_HERMES_EXECUTABLE','XIAOLIN_NATIVE_SCRATCH','XIAOLIN_HERMES_WRAPPER')) {
    $savedEnvironment[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
}
try {
    New-Item -ItemType Directory -Force -Path $tempDir, $releasesDir | Out-Null
    $projectKey = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($projectDir))).Replace('-','').Substring(0, 12).ToLowerInvariant()
    $nativeOutput = Join-Path ([IO.Path]::GetPathRoot($projectDir)) "xlb-out-$projectKey"
    $ownerPath = Join-Path $nativeOutput 'owner.txt'
    if (Test-Path -LiteralPath $nativeOutput) {
        if (-not (Test-Path -LiteralPath $ownerPath) -or (Get-Content -LiteralPath $ownerPath -Raw).Trim() -ne $projectDir) { throw '原生缓存目录归属不符，拒绝覆盖。' }
    } else {
        New-Item -ItemType Directory -Path $nativeOutput | Out-Null
        [IO.File]::WriteAllText($ownerPath, $projectDir, [Text.UTF8Encoding]::new($false))
    }
    $buildRoot = $projectDir
    if ($projectDir -match '[^\x00-\x7F]') {
        # 同盘 ASCII junction 避免 AGP 中文路径及 Expo realpath 后跨盘 relativePath。
        $asciiJunction = Join-Path ([IO.Path]::GetPathRoot($projectDir)) "xlb-src-$projectKey"
        if (Test-Path -LiteralPath $asciiJunction) { throw '临时 ASCII 入口已存在，请确认没有其他构建运行。' }
        New-Item -ItemType Junction -Path $asciiJunction -Target $projectDir | Out-Null
        $ownsAsciiJunction = $true
        $buildRoot = $asciiJunction
        Write-Host "临时构建映射: $buildRoot -> $projectDir"
    }
    $buildTemp = Join-Path $buildRoot '.gradle-tmp'
    $env:JAVA_HOME = $jdkDir
    $env:ANDROID_HOME = $sdkDir
    $env:ANDROID_SDK_ROOT = $sdkDir
    $env:PATH = "$jdkDir\bin;$sdkDir\platform-tools;$env:PATH"
    $env:TEMP = $buildTemp
    $env:TMP = $buildTemp
    $env:NODE_ENV = 'production'
    # Expo 会 realpath 依赖目录；在本次 Node 子进程内保留同一 ASCII 别名。
    $env:XIAOLIN_PHYSICAL_PROJECT = $projectDir
    $env:XIAOLIN_ASCII_PROJECT = $buildRoot
    $env:XIAOLIN_NATIVE_OUTPUT = $nativeOutput
    $pathPreload = @'
const fs = require('node:fs');
const source = process.env.XIAOLIN_PHYSICAL_PROJECT;
const alias = process.env.XIAOLIN_ASCII_PROJECT;
const remap = value => typeof value === 'string' && (value.toLowerCase() === source.toLowerCase() || value.toLowerCase().startsWith(source.toLowerCase() + '\\')) ? alias + value.slice(source.length) : value;
const originalPromise = fs.promises.realpath.bind(fs.promises);
fs.promises.realpath = async (...args) => remap(await originalPromise(...args));
const originalSync = fs.realpathSync.bind(fs);
const originalNative = fs.realpathSync.native.bind(fs);
fs.realpathSync = (...args) => remap(originalSync(...args));
fs.realpathSync.native = (...args) => remap(originalNative(...args));
'@
    $preloadPath = Join-Path $buildTemp 'ascii-realpath.cjs'
    [IO.File]::WriteAllText($preloadPath, $pathPreload, [Text.UTF8Encoding]::new($false))
    $env:NODE_OPTIONS = (($savedEnvironment['NODE_OPTIONS'] + ' --require "' + $preloadPath.Replace('\','/') + '"').Trim())
    Push-Location $buildRoot
    try {
        & node -e "const fs=require('node:fs'); if(fs.realpathSync(process.cwd()).toLowerCase()!==process.env.XIAOLIN_ASCII_PROJECT.toLowerCase()) throw new Error('ASCII path compatibility check failed')"
        if ($LASTEXITCODE -ne 0) { throw 'Node ASCII 路径兼容层自检失败。' }
    } finally { Pop-Location }
    $autolinkPath = Join-Path $androidDir 'build/generated/autolinking/autolinking.json'
    if (Test-Path -LiteralPath $autolinkPath) {
        $previousRoot = (Get-Content -LiteralPath $autolinkPath -Raw | ConvertFrom-Json).root
        if ($previousRoot -ne $buildRoot) {
            # 仅移动本副本生成的路径缓存；依赖及源码不变。
            $autolinkDirectory = Split-Path -Parent $autolinkPath
            Move-Item -LiteralPath $autolinkDirectory -Destination ($autolinkDirectory + '.previous-' + [guid]::NewGuid().ToString('N'))
        }
    }
    # Hermes Windows 可以读取中文源文件，但不能在 canonical 中文目录写 hbc。
    # 仅将其输出暂存 ASCII 目录，再用 Node 写回副本；不改变 RN/Expo 源码。
    $nativeScratch = Join-Path $nativeOutput 'hermes'
    New-Item -ItemType Directory -Force -Path $nativeScratch | Out-Null
    $env:XIAOLIN_HERMES_EXECUTABLE = Join-Path $buildRoot 'node_modules/hermes-compiler/hermesc/win64-bin/hermesc.exe'
    $env:XIAOLIN_NATIVE_SCRATCH = $nativeScratch
    $env:XIAOLIN_HERMES_WRAPPER = Join-Path $buildTemp 'hermes-ascii.cmd'
    $hermesWrapper = @'
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
const outIndex = args.indexOf('-out') + 1;
if (!outIndex || !args[outIndex]) throw new Error('Hermes output argument missing');
const destination = path.resolve(args[outIndex]);
const temporary = path.join(process.env.XIAOLIN_NATIVE_SCRATCH, 'bundle.hbc');
args[outIndex] = temporary;
const result = spawnSync(process.env.XIAOLIN_HERMES_EXECUTABLE, args, { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
for (const suffix of ['', '.map']) {
  if (fs.existsSync(temporary + suffix)) {
    fs.copyFileSync(temporary + suffix, destination + suffix);
    fs.unlinkSync(temporary + suffix);
  }
}
'@
    [IO.File]::WriteAllText((Join-Path $buildTemp 'hermes-ascii.cjs'), $hermesWrapper, [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText($env:XIAOLIN_HERMES_WRAPPER, "@echo off`r`nnode `"%~dp0hermes-ascii.cjs`" %*`r`n", [Text.ASCIIEncoding]::new())
    $gradleInit = @'
gradle.beforeProject { project ->
    ['com.android.application', 'com.android.library'].each { pluginId ->
        project.plugins.withId(pluginId) {
            project.extensions.getByName('androidComponents').finalizeDsl { android ->
                android.externalNativeBuild.cmake.buildStagingDirectory = new File(System.getenv('XIAOLIN_NATIVE_OUTPUT'), 'cmake/' + project.name)
            }
        }
    }
}
gradle.projectsEvaluated {
    gradle.rootProject.allprojects { project ->
        project.tasks.matching { it.name == 'createBundleReleaseJsAndAssets' }.configureEach { task ->
            task.hermesCommand.set(System.getenv('XIAOLIN_HERMES_WRAPPER'))
        }
    }
}
'@
    $initPath = Join-Path $buildTemp 'ascii-build.init.gradle'
    [IO.File]::WriteAllText($initPath, $gradleInit, [Text.UTF8Encoding]::new($false))
    # 子进程只在副本生成临时文件；Gradle 持久依赖继续复用用户缓存。
    $jvmArgs = "-Xmx4096m -XX:MaxMetaspaceSize=1024m -Dfile.encoding=UTF-8 -Djava.io.tmpdir=$buildTemp"
    Push-Location (Join-Path $buildRoot 'android')
    try {
        $gradleArgs = @('assembleRelease', '--console=plain', '--stacktrace', '--init-script', $initPath, "-PreactNativeArchitectures=$Architectures", "-Dorg.gradle.jvmargs=$jvmArgs")
        if ($RerunTasks) { $gradleArgs += '--rerun-tasks' }
        & .\gradlew.bat @gradleArgs
        if ($LASTEXITCODE -ne 0) { throw "Gradle 构建失败，退出码 $LASTEXITCODE。" }
    } finally { Pop-Location }

    $apkPath = Join-Path $androidDir 'app/build/outputs/apk/release/app-release.apk'
    if (-not (Test-Path -LiteralPath $apkPath)) { throw 'Gradle 未产生 release APK。' }
    & "$sdkDir\build-tools\36.0.0\apksigner.bat" verify --verbose --print-certs $apkPath
    if ($LASTEXITCODE -ne 0) { throw 'APK 签名验证失败，不归档。' }
    $suffix = if ($Architectures -eq 'x86_64') { '-emulator-x86_64' } else { '-lan' }
    $destApk = Join-Path $releasesDir "local-ledger-v$version$suffix.apk"
    Copy-Item -LiteralPath $apkPath -Destination $destApk -Force
    $hash = (Get-FileHash -LiteralPath $destApk -Algorithm SHA256).Hash
    Set-Content -LiteralPath "$destApk.sha256" -Value "$hash  $([IO.Path]::GetFileName($destApk))" -Encoding UTF8
    Write-Host "已归档: $destApk"
    Write-Host "SHA256: $hash"
    Write-Host '此 APK 沿用项目 debug 签名；未安装到任何设备。'
} finally {
    if ($nativeScratch -and (Test-Path -LiteralPath $nativeScratch) -and -not (Get-ChildItem -LiteralPath $nativeScratch -Force | Select-Object -First 1)) { [IO.Directory]::Delete($nativeScratch) }
    if ($ownsAsciiJunction -and (Test-Path -LiteralPath $asciiJunction)) {
        # 只删除 junction 本身，绝不递归删除目标内容。
        [IO.Directory]::Delete($asciiJunction)
    }
    foreach ($key in $savedEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($key, $savedEnvironment[$key], 'Process')
    }
}
