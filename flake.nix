{
  description = "SuperCollider Tools: a VS Code/VSCodium extension for SuperCollider";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs =
    {
      self,
      nixpkgs,
      flake-utils,
    }:
    flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = import nixpkgs { inherit system; };
        inherit (pkgs) lib;

        packageJson = lib.importJSON ./package.json;
        inherit (packageJson) publisher version;
        extName = packageJson.name;
        extUniqueId = "${publisher}.${extName}";

        src = lib.fileset.toSource {
          root = ./.;
          fileset = lib.fileset.unions [
            ./package.json
            ./package-lock.json
            ./tsconfig.json
            ./src
            ./test
            ./icon.png
            ./language-configuration.json
            ./syntaxes
            ./snippets
            ./CHANGELOG.md
            ./LICENSE.md
            ./README.md
          ];
        };
      in
      {
        packages.default = pkgs.buildNpmPackage {
          pname = extName;
          inherit version src;

          # Computed with: nix run nixpkgs#prefetch-npm-deps -- package-lock.json
          npmDepsHash = "sha256-jC4bzQ6eSd/sRZpi1gARi0Z1cKoCQFEWNSblyri0uFA=";

          npmBuildScript = "compile";
          # There are no runtime dependencies to prune; everything in
          # devDependencies is only needed to compile the TypeScript sources.
          dontNpmPrune = true;

          installPhase = ''
            runHook preInstall

            dir=$out/share/vscode/extensions/${extUniqueId}
            mkdir -p "$dir"
            cp -r package.json out icon.png language-configuration.json \
              syntaxes snippets CHANGELOG.md LICENSE.md README.md "$dir"/

            runHook postInstall
          '';

          passthru = {
            vscodeExtPublisher = publisher;
            vscodeExtName = extName;
            vscodeExtUniqueId = extUniqueId;
          };

          meta = {
            description = packageJson.description;
            homepage = packageJson.homepage;
            license = lib.licenses.mit;
            platforms = lib.platforms.all;
          };
        };

        devShells.default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_22
            npm-check-updates
          ];

          shellHook = ''
            export PATH="$PWD/node_modules/.bin:$PATH"
          '';
        };
      }
    );
}
