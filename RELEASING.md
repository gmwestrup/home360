# Releasing Home360

## Publish the first release

1. On github.com, create a repository named **home360** and initialize it with a README. The package uses **main** as the default branch.
2. Open **Settings → Actions → General → Workflow permissions**, select **Read and write permissions**, and save.
3. In GitHub Desktop, choose **File → Clone repository**, select **home360**, and choose the local checkout location. Use **Repository → Show in Explorer** to find it. Extract the ZIP into the checkout’s parent folder and replace the starter README.
4. In GitHub Desktop, review the changes, **Commit to main**, and **Push origin**. The first push containing `package.json` triggers the **Release** workflow for **v1.1.0**.
5. Check **Actions → Release**, then **Releases**. After the first image publication, open your GitHub profile, select **Packages → home360 → Package settings**, and set visibility to **Public** if your NAS should pull the image without signing in.

## Prepare a release

1. Put release notes under **Unreleased** in [CHANGELOG.md](CHANGELOG.md).
2. Run `python tools/bump_version.py X.Y.Z` from the project folder. The helper updates the npm manifest, lockfile, README version badge and changelog. The retained Flask application keeps its own v1 version.
3. In GitHub Desktop, review the changes, **Commit to main**, then **Push origin**.
4. On GitHub choose **Actions → Release** and open the run. When it succeeds, check **Releases** for the full source ZIP, Docker ZIP, Windows ZIP, executable, and checksums.
5. The release job dispatches **Publish Docker image** for the tag. After the first publish, open your GitHub profile, select **Packages → home360 → Package settings** and set visibility to **Public** so a NAS can pull the image without signing in.

Release checks all supported version mirrors and the changelog, builds and tests source, builds the portable executable, checks for an existing tag or release, and builds source and edition archives. It creates a release for a new version automatically on a qualifying main push. There is no manual tag step.

If the job fails before the release exists, inspect the failing job on **Actions**, fix it, then use **Re-run all jobs** or **Actions → Release → Run workflow**. If the release exists and only image dispatch or publication failed, go to **Actions → Publish Docker image → Run workflow** and select the existing release tag. The release workflow leaves existing tags and releases alone.



