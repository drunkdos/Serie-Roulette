{ buildNpmPackage, makeWrapper, nodejs_22, src }:

buildNpmPackage {
  pname = "serie-roulette";
  version = "0.1.0";

  inherit src;
  npmDepsHash = "sha256-/ySYVKUSlqesYBry+T5kBIAnrLV/0k9qpFMiaUZWT9w=";
  npmBuildScript = "build";

  nativeBuildInputs = [ makeWrapper ];

  installPhase = ''
    runHook preInstall

    mkdir -p $out/lib/serie-roulette
    cp -r dist server.mjs $out/lib/serie-roulette/

    makeWrapper ${nodejs_22}/bin/node $out/bin/serie-roulette \
      --add-flags "$out/lib/serie-roulette/server.mjs"

    runHook postInstall
  '';
}
