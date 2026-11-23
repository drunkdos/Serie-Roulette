{
  description = "Serie Roulette, applicazione web per scegliere serie TV";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs systems;
    in {
      packages = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in {
          default = pkgs.buildNpmPackage {
            pname = "serie-roulette";
            version = "0.1.0";
            src = ./.;

            npmDepsHash = "sha256-/ySYVKUSlqesYBry+T5kBIAnrLV/0k9qpFMiaUZWT9w=";
            npmBuildScript = "build";

            nativeBuildInputs = [ pkgs.makeWrapper ];

            installPhase = ''
              runHook preInstall

              mkdir -p $out/lib/serie-roulette
              cp -r dist server.mjs $out/lib/serie-roulette/

              makeWrapper ${pkgs.nodejs_22}/bin/node $out/bin/serie-roulette \
                --add-flags "$out/lib/serie-roulette/server.mjs"

              runHook postInstall
            '';
          };

          serie-roulette = self.packages.${system}.default;
        });

      nixosModules = {
        serie-roulette = import ./nix/module.nix;
        default = self.nixosModules.serie-roulette;
      };
    };
}
