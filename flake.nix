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
          default = pkgs.callPackage ./nix/package.nix { src = ./.; };

          serie-roulette = self.packages.${system}.default;
        });

      nixosModules = {
        serie-roulette = import ./nix/module.nix;
        default = self.nixosModules.serie-roulette;
      };
    };
}
