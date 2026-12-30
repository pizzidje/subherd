# Making a release

For the maintainer. Work happens on the branch `next`, and so do tags. `main` holds only what is released, because Claude Code installs the plugin straight from it.

    tag v… on next → checks and tests → builds, each installed and tried → SHA256SUMS and proof of origin → a draft
    you publish the draft → you move main forward to the tag: now people get the plugin
                          → npm, VS Code Marketplace and Open VSX, each after a click of its own

**Certificates, keys, passwords and codes go only where this page says.** Never into a chat, an issue, a file of the project or a command with the value in it. Type them yourself.

**Final** marks what can't be undone.

- [Before the first release](#before-the-first-release)
- [Every release](#every-release)
- [When a step fails](#when-a-step-fails)
- [Take a bad version back](#take-a-bad-version-back)
- [A trial](#a-trial)

## Before the first release

Go from top to bottom. Your address and the names come first: once they are out, a shown address or a lost name can't be taken back.

### 1. Your e-mail address

Every commit shows the address of whoever wrote it and of whoever put it there, and **npm shows the address of your account with every package**, also with the small one of the next step. What was public once can't be taken back. So before anything else:

1. For npm, take an address that everybody may see. GitHub's hidden one doesn't work there, because npm sends mail to it. If you have an account already, look which address it has, and change it first.
2. On GitHub, in the settings of **your account**, under **Emails**: tick **Keep my email addresses private** and **Block command line pushes that expose my email**. The page then shows an address that ends in `users.noreply.github.com`.
3. In the folder of the public project, and in every later copy of it, put that address between the quotes:

        git config user.email ""

4. Before the first push, look at every line that this shows. Both addresses have to end in `noreply.github.com`:

        git log --format="%h %ae %ce"

**Don't rely on GitHub to stop you.** All that it promises about the second setting is to look at the most recent commit of a push, and at who wrote that one. An older commit in the same push can still show your address. The job **addresses** of **Tests** looks at all of them, and a release waits for it, but only after the push, when the address is out already. In a pull request from a branch of this repository, which only you can make, it is an error too. For somebody who helps from a copy it only warns: their address is their own choice, and a commit that was merged can't be changed any more.

### 2. The names in the stores

`README.md` tells everybody to run `npx subherd`. Whoever has that name on npm decides what runs then, and an account alone doesn't keep a name. So all three places are yours before anybody can read the page. All commands of this step are typed in the folder of the project, and need its packages:

    npm ci

*npm:*

1. Make an account on [npmjs.com](https://www.npmjs.com) with the address from step 1, and switch on two-factor authentication.
2. Make the package that keeps the name, in a new folder that belongs to no git repository. It holds a page and nothing to run. Read both of its files:

        node scripts/release/placeholder.mjs /tmp/subherd-first

3. Upload it. Type the password and the code yourself. **Final:** this takes the name and the number 0.0.1, and shows the address of your account.

        npm login
        npm publish /tmp/subherd-first --access public
        npm logout

   If npm says that the name belongs to somebody else, stop here: every page of the project would send people to that package. After the upload it can take some minutes until the package is there. npm may list a version `0.0.0-stage` beside it, which is its own.
4. **Right after that:** in the settings of the package, **Publishing access** has to be the choice that requires two-factor authentication **and disallows tokens**. **Look yourself:** it may be on already, but npm's own pages say that a new package starts with the other one, which also takes tokens. It doesn't stop the workflow, which has no token.

npm may take back a name that is only kept, so make the first release soon after.

*VS Code Marketplace:* on the [publishers page](https://marketplace.visualstudio.com/manage), **Create publisher**. Its ID has to be the `publisher` in `packages/vscode/package.json`, and can't be changed later. If you have a publisher already, make a second one all the same. Everybody sees its name with the extension, so fill in nothing else that you don't want to show.

*Open VSX:*

1. Make an [Eclipse account](https://accounts.eclipse.org/user/register) and give your GitHub name in it. Eclipse says that others may see your name and address there. Log in to [open-vsx.org](https://open-vsx.org) with GitHub. Then, under **Settings > Profile**, **Log in with Eclipse**, and sign the Publisher Agreement. Its button is only there after that login.
2. Make the namespace, once, under **Settings > Namespaces > Create namespace**. It is the same publisher as above, and this needs no token. The site then speaks of claiming the namespace. That is something else, and comes [after the first release](#7-connect-the-stores).
3. Make a token under **Settings > Access Tokens**, tick **Publishing only**, and keep it in your password manager. Such a token can publish, but not make a namespace or delete anything: there it is refused as "Invalid access token".

### 3. The repository

On GitHub, make the repository as **Private**, and without any file. Push nothing to it but the project as everybody may see it, because its whole history opens with it.

**Before the first push, run the tests in the very folder that goes out.** It has the finished plugin in `plugin/`, and not every file of the folder that you work in. So a test can fail there alone, and would then stop every run on GitHub.

    npm ci && node node_modules/electron/install.js
    npm run typecheck && npm test && npm run test:vscode

The first line fetches the packages and Electron, and the last command needs VS Code on your computer. On a Mac, leave the screen unlocked until the end, because one test needs it. Push only when nothing failed.

**Before you open it, `main` has to hold a plugin that you would release.** From the moment the repository is public, everybody can install the plugin from there, before any release. So do steps 1 to 4 of [every release](#every-release) first, and bring the result to `main`. The version of that plugin is used from then on: with any other content it needs a higher one, and the release checks that.

Then, in this order. All of it is on GitHub, under **Settings** of the repository.

1. **Actions > General > Actions permissions:** allow only actions created by GitHub, and tick **Require actions to be pinned to a full-length commit SHA**.
2. **Actions > General > Workflow permissions:** choose read access only, and leave **Allow GitHub Actions to create and approve pull requests** off.
3. **Look at what else will be seen:** everything that happened in the repository while it was private. Branches, tags, pull requests and issues open with it, and so do the runs of the workflows with their logs. Go through each of these pages. Then look for your address in every commit that is there, also in those that `main` doesn't have:

        git fetch --all --tags
        node scripts/release/addresses.mjs

   If it finds one that was ever pushed, or if a pull request or a log shows what nobody should see, make a new repository and push the clean project there. GitHub may keep a commit that no branch has any more.
4. **Open the repository:** **General > Danger Zone > Change visibility**. What was public once can be copied by anybody, so this is **final**. The next points need a public repository on GitHub's free plan. Do them at once.
5. **Advanced Security**, or **Code security** where it has that name: enable **Private vulnerability reporting**. `SECURITY.md` promises this way, and without it a weakness can only be reported in public. Then open the repository's **Security** page once as somebody who is not logged in as you, such as in a private window: **Report a vulnerability** has to be there.
6. **Actions > General > Approval for running fork pull request workflows:** choose **Require approval for all external contributors**. This is only there for public repositories.
7. **Make the branch `next`** at the same commit as `main`:

        git push origin main:refs/heads/next

8. **Rules > Rulesets**, these four, all with the enforcement **Active**:

   | For | Rules | Who may bypass |
   |---|---|---|
   | tags `v*` | Restrict creations, updates and deletions | you |
   | branch `main` | Restrict updates | you |
   | branch `main`, a second one | Block force pushes, restrict deletions | nobody, you neither |
   | branch `next` | Require a pull request before merging, with **Required approvals: 0**; require status checks to pass (every job of **Tests**); block force pushes; restrict deletions | nobody |

   With more than 0 approvals you could not merge anything alone, because nobody approves their own pull request. GitHub offers the jobs of **Tests** by name once they ran.

   To let yourself bypass: **Bypass list > Add bypass**, choose yourself, or **Repository admin** if your name isn't offered, and leave it at **Always allow**.

   `main` needs two, because whoever may bypass a ruleset may bypass all of it. GitHub says that the rules of several rulesets add up, but not that a bypass counts only for its own. So try it once, on a branch that nobody uses, as soon as `next` has a second commit: add `main-try` to the branches of **both** rulesets for `main`, then

        git push origin next~1:refs/heads/main-try
        git push origin next:refs/heads/main-try
        git push --force origin next~1:refs/heads/main-try
        git push origin :refs/heads/main-try

   The first two have to work, and GitHub has to refuse the last two. If it takes one of those, your bypass counts for everything: then only your own care protects `main`. At the end, take `main-try` out of both rulesets again and delete the branch.
9. **Releases > Enable release immutability.** After that, nobody can exchange a file of a published release, you neither.

**Never merge a pull request into `main`.** Strangers' pull requests go there by default, and because of your bypass GitHub lets you merge one with a click. Everybody would get that plugin at once, and no tag could follow until you [bring the two together again](#when-main-has-something-of-its-own). Change its base to `next` first: **Edit** beside the title, choose `next`, **Change base**, then close and reopen it, so that the tests run again. A job of **Tests** named `base` fails on such a pull request and says the same. It is only a reminder, since a pull request can also change that job.

### 4. Four environments

**Environments > New environment**, once for each name, spelled exactly so: `mac-app`, `npm`, `marketplace`, `open-vsx`. In each of them:

1. Tick **Required reviewers** and add yourself. Leave **Prevent self-review** off, or nobody could approve.
2. Untick **Allow administrators to bypass configured protection rules**. GitHub ticks it by itself, and the release stops while it is on.
3. **Deployment branches and tags > Selected branches and tags > Add rule:** the type **Tag**, the pattern `v*`.
4. **Save protection rules.**

A release checks this first. GitHub would make a missing environment by itself, without any protection.

### 5. Apple's certificate

You need a paid membership in the Apple Developer Program.

**Decide first whether the name on the certificate may be public.** It is in every signed app, and anybody can read it there, such as with `codesign -dvv`. For a membership as a person it is the legal name. With the first signed release that is **final**. There are two other ways: a membership as an organisation, whose name is shown then, or no app for the Mac, for which the release and the pages would have to be changed first. Until you have decided, publish no release.

**A public release needs this step and the next one,** because `docs/install.md` tells people that the Mac app is signed and was checked by Apple. Without the five secrets **mac** stops, and no draft is made of an app that Apple hasn't checked. Only [a trial](#a-trial) goes without them.

**Is there already one under My Certificates? Then go on with exporting it.** To look: open **Keychain Access** with Spotlight, the keychain **login**, **My Certificates**. It begins with "Developer ID Application". Don't make a second one without need: Apple allows only a few, and they are hard to get rid of.

*A new one*, with Xcode, as [Apple describes it](https://developer.apple.com/documentation/xcode/sharing-your-teams-signing-certificates). **Not tried here.** Only the Account Holder can do this.

1. **Xcode > Settings > Accounts**. Select your Apple Account, then your team.
2. **Manage Certificates**, then **+** in the lower left corner, and **Developer ID Application**, not Installer.
3. **Done**. It is in the keychain **login** now.

(Older guides use the Certificate Assistant in the menu of Keychain Access. A new macOS may not have it there.)

*Export it:*

1. In Keychain Access, under **My Certificates**, select it. **File** > **Export Items…**, as a `.p12` file.
2. Give it a new, long password: at least 8 characters, no spaces, no quotation mark at the start. The build refuses any other: electron-builder writes the password into its log and hides it only up to the first space or the second quotation mark, and something shorter can't be hidden without also hiding parts of ordinary words. Keep it in your password manager.

*Give both to GitHub.* This needs the [GitHub command line](https://cli.github.com), logged in, and the environments from above. The first line hands the file on without showing it. The second one asks for the password, and shows nothing while you type:

    base64 -i ~/Downloads/certificate.p12 | gh secret set CSC_LINK --env mac-app --repo pizzidje/subherd
    gh secret set CSC_KEY_PASSWORD --env mac-app --repo pizzidje/subherd

Never write a value into the command itself, as with `--body`: the terminal keeps every command in its history. These lines leave only names there.

### 6. Apple's key for the check

1. In [App Store Connect](https://appstoreconnect.apple.com/access/integrations/api): **Users and Access > Integrations > App Store Connect API > Team Keys**. The first time, the Account Holder has to request access.
2. Make a key with the access **Developer**. If Apple later refuses it, make one with **App Manager**.
3. Download it. **Final:** that works only once. Its name is `AuthKey_….p8`.
4. Hand it on, and then the two values that stand on that page. Paste each when it is asked for:

        base64 -i ~/Downloads/AuthKey_XXXX.p8 | gh secret set APPLE_API_KEY_BASE64 --env mac-app --repo pizzidje/subherd
        gh secret set APPLE_API_KEY_ID --env mac-app --repo pizzidje/subherd
        gh secret set APPLE_API_ISSUER --env mac-app --repo pizzidje/subherd

   `APPLE_API_KEY_ID` is the **Key ID** in the list, and `APPLE_API_ISSUER` the **Issuer ID** above it.
5. Look whether everything is right. The first line has to name all five: `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY_BASE64`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`. The second shows your last commands, and no value may be in them:

        gh secret list --env mac-app --repo pizzidje/subherd
        fc -l -20

6. Keep both files where only you can reach them, not in Downloads, and empty the Trash.

It is all five secrets or none: with some of them the build stops.

**What remains,** in two places where no check of ours can help:

- electron-builder and the packages it needs see the certificate and the key while they sign. A bad version of one of them could take both.
- Every package that builds the app can put its own code into it. That code is then signed and released like ours, and no sum can notice: the sums only say that a file is the one that was built.

All packages come from `package-lock.json` alone. So look at every change of that file **before you merge it**, and once more before you approve a release: is each new package and each new version one that you wanted?

### 7. Connect the stores

- **VS Code Marketplace:** in your publisher, **Trusted Publishing > Create**, with this owner and repository, the workflow `publish.yml` and the environment `marketplace`. There is no secret.
- **Open VSX:** give the token to the environment, as the secret `OVSX_PAT`. Paste it when it is asked for:

        gh secret set OVSX_PAT --env open-vsx --repo pizzidje/subherd

- **npm: on the day of the first release, not earlier.** In the settings of the package, **Trusted Publisher > GitHub Actions**, with this owner and repository, the workflow `publish.yml` and the environment `npm`, and allow `npm publish`. It ends by itself when nothing is published with it within two days. There is no secret.

`latest` is what people get from npm who name no version. As long as there is no finished version, the workflow gives it to the newest early one. After 1.0.0, early versions get the tag `beta`, and `latest` stays with the finished ones. Once the first release is on npm, say on the package from step 2 what it was, with `npm login` before and `npm logout` after it:

    npm deprecate subherd@0.0.1 "Only a page. Take the newest version."

**Once the first release is in the Marketplace, claim the namespace on Open VSX.** Until then the extension has a warning sign there, because nobody owns its namespace. Ask for it with [this form](https://github.com/EclipseFdn/open-vsx.org/issues/new?template=claim-namespace-ownership.yml). Your request is public, under your GitHub name. The form's first way asks for the same publisher in the Marketplace, with an extension that names its public repository, and for a GitHub account with 12 months of public history.

## Every release

1. **Set the version.** The second number is the one of the extension, which takes no suffix. Both have to be higher than all that are out.

        node scripts/set-version.mjs 1.0.0-beta.1 0.9.0

2. **Write the changes** into `CHANGELOG.md` under a heading that is the version alone, such as `## 1.0.0-beta.1`. The release takes its text from there.
3. **Build the plugin again** and put it into `plugin/`:

        npm run package:plugin
        rm -r plugin && cp -R dist/plugin plugin

4. **Check:** `npm test`, then `node scripts/release-check.mjs`. The second one names [what is not ready yet](#what-release-check-looks-at).
5. **Bring it to `next`** with a pull request, and merge it when **Tests** is green. **Never merge into `main`:** if a pull request has `main` as its base, change that to `next` first. Look at what changed in `package-lock.json` before you merge.
6. **Tag the commit that is on `next` now**, and push only the tag:

        git switch next && git pull
        git tag v1.0.0-beta.1
        git push origin v1.0.0-beta.1

7. **Actions > Release** waits after the tests. Look whether the tag and the commit are yours, and what changed in `package-lock.json`. Then **Review deployments > mac-app > Approve and deploy**. Any request that you did not start: **Reject**.
8. **Releases** has a draft at the end. Go on only when the whole run is green **and the draft has 7 files of its own**: two `.dmg`, `.exe`, `.deb`, `.vsix`, `.tgz` and `SHA256SUMS`. Read its text: it has to say that the Mac app is signed. Download the installer for your computer and try it.
9. **Publish release. Final:** from now on people can have it, and with immutable releases neither the files nor the tag can change, or ever be used again.
10. **Move `main` forward to the tag.** From now on people get this plugin. **Final:** its version is used.

        git push origin "v1.0.0-beta.1^{commit}:refs/heads/main"

    Git refuses this when `main` has something that the tag hasn't. Then [bring the two together](#when-main-has-something-of-its-own), and never force it. The stores wait until then.
11. **Actions > Stores** waits three times. Approve `npm`, `marketplace` and `open-vsx`, each when you want it. They take the files of the release, check them again and build nothing. **Final:** no store takes a number twice. "**Move main to the tag first**" means that step 10 is missing: do it, then **Re-run failed jobs**, and approve again.

Numbers only rise, and `main` only moves forward. So an older line can't be repaired this way: after 1.1.0 there is no 1.0.1, but a 1.1.1.

### What release-check looks at

`node scripts/release-check.mjs` needs no network and changes nothing. It names:

- versions that differ or are none, and packages of the project that ask for another version than the one that is there;
- a missing `LICENSE`, `THIRD-PARTY.md` or `CHANGELOG.md`, which the packages take from the root of the project;
- a missing licence, publisher, icon or address for new versions;
- parts of the Windows installer whose licence nobody could make out, as long as you decided nothing about them;
- what `scripts/only-here.mjs` adds, in a copy of the project that has this file.

For such a part there are three ways: keep it and say so openly, replace it, or publish Windows without an installer. To keep it, fill in its `decision` in `scripts/installer/parts.json`, with the day and your reason in a sentence:

    "decision": { "date": "2027-01-15", "sentence": "Why it stays." }

This is your decision, so nobody else fills it in. Whoever changes electron-builder's version has to look at that file again.

### Building on your own computer

`npm run package:desktop` makes the installer for the system you are on, in `packages/desktop/release`. On a Mac without a certificate it gets a signature that names nobody, and your keychain is left alone. That is enough for trying it.

**Build signed apps on GitHub, not on your own Mac**. electron-builder hands the certificate's password to another program in a way that every program on the computer can read, and leaves its keychains in your list of keychains. GitHub's computer is thrown away afterwards.

What the release uses there, if you ever need it elsewhere:

- `npm run package:desktop -- --release`, with both pairs of hyphens, fails unless the app is signed by a developer **and** checked by Apple. It reads `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` and `APPLE_API_KEY`. The last one is **the path of the key's file**, not the key itself; `APPLE_API_KEY_BASE64` is only for GitHub, where the release makes that file from it.
- `node scripts/check-package.mjs <app> --release` asks the same of an app that is packed already.

## When a step fails

Before the draft is published and `main` is moved, nobody has anything new, so nothing is urgent. **Re-run failed jobs** is right when the network, Apple or GitHub had a problem. For a fault in the project, repair it first and start again with a new tag.

| What fails | What to do |
|---|---|
| **check** | The line says what is wrong: the tag and a version differ, a number is not higher than what is out, the plugin changed without a higher version, an environment isn't protected, the tag is not on `next`. "main holds something that this tag does not have": [bring the two together](#when-main-has-something-of-its-own). |
| **test** | Repair it on `next`. |
| **test**, in the job **addresses** | One of your commits shows your own address. Do [step 1](#1-your-e-mail-address), so that the next one doesn't. The address is out, and GitHub may keep the commit even when no branch has it. In a pull request, write the commits of its branch again before you merge it. If `next` has the commit already, it has to lose it: set its ruleset to **Disabled**, write the commits again that `main` doesn't have, push them with force, and set the ruleset back to **Active** at once. Then tag again. |
| **mac**, "The secrets for signing are missing" | Do [step 5](#5-apples-certificate) and the one after it. |
| **mac**, "Only some of what signing needs is there" | Add the secrets that it names. |
| **mac**, while signing | The password or the certificate is wrong or has ended. Export it again and replace both secrets. |
| **mac**, while Apple checks | See [Apple's state](https://developer.apple.com/system-status/). There may also be new terms to accept in your Apple account. |
| **mac-try**, **windows** or **linux**, while trying the app | The installer is broken for people too. Don't publish. |
| Any job, "is not the file that was built" or "does not belong here" | Stop. Something in this run exchanged or added a file. Approve nothing more, and find out which job it was. |
| **draft**, "There is a draft … already" | Delete that draft, then re-run the job. |
| **draft**, "is at another commit now" | The tag was moved while this run was on. Cancel the run. |
| **draft**, "The draft was not whole" | It is removed already. Re-run the job. If a draft with fewer than 7 files is left all the same, delete it. |
| Moving `main` is refused | `main` has something that the tag hasn't. The release is out on GitHub, but the plugin stays the old one and the stores refuse it, and this release will never get there. Reject what waits in **Stores**, and [bring the two together](#when-main-has-something-of-its-own) for the next one. |
| **Stores**, "is not the file that was built" or the proof of origin | Stop. Somebody or something exchanged a file. Approve nothing, and take the release back. |
| **Stores**, anything else | Re-run that job. The others don't depend on it. A store that has the version already says so. |

To start again with the same number, while the draft was never published and `main` not moved: **first cancel the old run** under **Actions**, or it could make a draft from the old commit. Then delete the draft, then the tag, and tag again.

    git push origin :refs/tags/v1.0.0-beta.1
    git tag -d v1.0.0-beta.1

A published version never comes back with other content. Take the next number.

### When main has something of its own

This happens when somebody merged into `main`, or pushed there. `main` can't go back, so `next` has to take in what it has:

1. Look at what it is: `git fetch origin && git log origin/next..origin/main`. People have that plugin already. If it is harmful, hurry.
2. Make a pull request **from `main` into `next`**. If you don't want some of it, still merge it all, and take that out again with another pull request.
3. Merge it with **Create a merge commit**. After **Squash** or **Rebase** GitHub would still say that the two are apart.
4. Raise the versions, higher than what is on `main` too, with `node scripts/set-version.mjs`, and make a new release from the start. A number that is out on GitHub is used.

## Take a bad version back

First release a repaired version where you can. People who update get that one, and most stores refuse a number for ever once it was used.

| Where | How |
|---|---|
| GitHub | Write at the top of the release's text what is wrong. If the files do harm, delete the release. **Final:** its tag can't be used again. |
| npm | `npm deprecate subherd@VERSION "why, and which version to take"`. Within 72 hours also `npm unpublish subherd@VERSION`, which is **final**. Later only under [npm's conditions](https://docs.npmjs.com/policies/unpublish). If it was `latest`: `npm dist-tag add subherd@GOOD latest`. |
| VS Code Marketplace | On the [publishers page](https://marketplace.visualstudio.com/manage), **More Actions > Unpublish** hides the whole extension. **Remove** is **final**. |
| Open VSX | `npx --no -- ovsx unpublish subherd.subherd --versions 0.9.0`. A token that is for publishing only can't do this, so make another one, and delete it afterwards. Type `read -rs OVSX_PAT && export OVSX_PAT` first and paste it, and `unset OVSX_PAT` at the end. |
| The plugin | People have it from `main`, which only moves forward. So bring the good state to `next` **with a higher version**, make a release of it, and move `main` to that tag. With the old number Claude Code won't fetch it. |

**When a key may have got out:** first make it useless, then look how it happened.

- Apple's key: **Revoke** in App Store Connect, at the same place where you made it.
- The certificate: ask Apple to revoke it (**final**), by e-mail to the address under "Compromised certificates" on [Apple's page](https://developer.apple.com/support/certificates/). After that nobody can install a version that was signed with it, so make a new certificate and a new release at once.
- Open VSX: delete the token on open-vsx.org.
- npm and the Marketplace have no key. Remove the trusted publisher there.

Then replace the secret in its environment, and look through **Actions** and the stores for something that you didn't start.

## A trial

A version `0.0.0-…` runs through the whole release and can go to no store: `Stores` refuses it, even if somebody publishes the draft. **It works only in a private copy of the project.** In the public one **check** stops it.

    git switch -c trial
    node scripts/set-version.mjs 0.0.0-try 0.0.0
    git commit -am "Try a release"
    git tag v0.0.0-try
    git push origin v0.0.0-try

It needs no secrets, no environments and no branch `next`. The app is unsigned, and the proof of origin is left out. It costs minutes of your plan.

Clean up: cancel the run if it is still on, delete the draft, then the tag as above, the branch, the run under **Actions** and the environment `mac-app` if GitHub made it.
