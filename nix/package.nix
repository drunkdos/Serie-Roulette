{ buildNpmPackage, makeWrapper, nodejs_22, src }:

buildNpmPackage {
  pname = "serie-roulette";
  version = "0.1.0";

  inherit src;
  nodejs = nodejs_22;
  npmDepsHash = "sha256-/ySYVKUSlqesYBry+T5kBIAnrLV/0k9qpFMiaUZWT9w=";
  npmBuildScript = "build";

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall

    mkdir -p $out/lib/serie-roulette
    cp -r dist server.mjs shared.mjs hash-password.mjs $out/lib/serie-roulette/

    makeWrapper ${nodejs_22}/bin/node $out/bin/serie-roulette \
      --add-flags "$out/lib/serie-roulette/server.mjs"

    makeWrapper ${nodejs_22}/bin/node $out/bin/serie-roulette-hash-password \
      --add-flags "$out/lib/serie-roulette/hash-password.mjs"

    runHook postInstall
  '';
}
