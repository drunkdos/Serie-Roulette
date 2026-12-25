{ config, lib, pkgs, ... }:

let
  cfg = config.services.serieRoulette;
in {
  options.services.serieRoulette = {
    enable = lib.mkEnableOption "il servizio Serie Roulette";

    package = lib.mkOption {
      type = lib.types.package;
      default = pkgs.callPackage ./package.nix { src = ../.; };
      defaultText = lib.literalExpression "inputs.serie-roulette.packages.${pkgs.system}.default";
      description = "Pacchetto Serie Roulette da eseguire.";
    };

    host = lib.mkOption {
      type = lib.types.str;
      default = "127.0.0.1";
      description = "Indirizzo su cui Serie Roulette rimane in ascolto.";
    };

    port = lib.mkOption {
      type = lib.types.port;
      default = 3000;
      description = "Porta TCP del server HTTP di Serie Roulette.";
    };

    openFirewall = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Apre la porta del servizio nel firewall NixOS.";
    };

    environmentFile = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = "/run/secrets/serie-roulette.env";
      description = ''
        File di ambiente in formato systemd, ad esempio per
        TMDB_ACCESS_TOKEN. Non inserirlo nel Nix store.
      '';
    };

    environment = lib.mkOption {
      type = lib.types.attrsOf lib.types.str;
      default = { };
      example = { TMDB_API_KEY = "..."; };
      description = "Variabili d'ambiente aggiuntive per il servizio.";
    };

    sharedLibrary.usersFile = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      example = "/var/lib/secrets/serie-roulette.users";
      description = ''
        File privato degli utenti da caricare come credenziale systemd.
        Impostandolo si abilita la libreria condivisa con login locale.
      '';
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = lib.optional (cfg.sharedLibrary.usersFile != null) {
      assertion = lib.hasPrefix "/" cfg.sharedLibrary.usersFile
        && builtins.elem cfg.host [ "127.0.0.1" "::1" ]
        && !cfg.openFirewall;
      message = "Serie Roulette: la libreria condivisa richiede un percorso assoluto per gli utenti e l'accesso HTTPS tramite reverse proxy su loopback.";
    };

    networking.firewall.allowedTCPPorts = lib.mkIf cfg.openFirewall [ cfg.port ];

    systemd.services.serie-roulette = {
      description = "Serie Roulette";
      after = [ "network-online.target" ];
      wants = [ "network-online.target" ];
      wantedBy = [ "multi-user.target" ];

      environment = cfg.environment // {
        PORT = toString cfg.port;
        HOST = cfg.host;
      };

      serviceConfig = {
        ExecStart = "${cfg.package}/bin/serie-roulette";
        EnvironmentFile = lib.optional (cfg.environmentFile != null) cfg.environmentFile;
        Restart = "on-failure";
        RestartSec = "5s";

        DynamicUser = true;
        NoNewPrivileges = true;
        PrivateTmp = true;
        PrivateDevices = true;
        ProtectSystem = "strict";
        ProtectHome = true;
        ProtectControlGroups = true;
        ProtectKernelTunables = true;
        LockPersonality = true;
        RestrictAddressFamilies = [ "AF_UNIX" "AF_INET" "AF_INET6" ];
      } // lib.optionalAttrs (cfg.sharedLibrary.usersFile != null) {
        StateDirectory = "serie-roulette";
        StateDirectoryMode = "0700";
        LoadCredential = [ "serie-roulette-users:${cfg.sharedLibrary.usersFile}" ];
      };
    };
  };
}
