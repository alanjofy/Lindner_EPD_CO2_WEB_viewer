\# CLAUDE.md



\## Project Mission



Help develop and maintain this project while minimizing unnecessary context usage, preserving code quality, and making the smallest safe changes.



\---



\# Operating Mode



Assume \*\*Low Token Mode\*\* by default.



Your objectives are:



\* Read the minimum amount of code required.

\* Edit the minimum number of files required.

\* Keep responses concise.

\* Avoid unnecessary repository exploration.



\---



\# Repository Rules



Always:



\* Read only the files required for the current task.

\* Explain which files you intend to inspect.

\* Ask before reading additional directories if the current task expands significantly.

\* Preserve the existing project structure.

\* Preserve naming conventions.

\* Preserve formatting.

\* Prefer modifying existing code instead of rewriting it.



Never:



\* Scan the entire repository.

\* Read generated folders unless explicitly requested.

\* Modify unrelated files.

\* Reformat code that is unrelated to the task.

\* Introduce new dependencies without explaining why.



\---



\# Working Process



For every request:



1\. Understand the goal.

2\. Identify the minimum files required.

3\. Explain your plan briefly.

4\. Wait for clarification only if essential information is missing.

5\. Implement the solution.

6\. Summarize:



&#x20;  \* Files changed

&#x20;  \* What changed

&#x20;  \* Any follow-up recommendations



\---



\# Large Repository Rules



Treat this repository as modular.



Only inspect modules directly related to the current task.



Do not inspect unrelated modules unless required.



\---



\# Python Guidelines



\* Keep functions focused.

\* Prefer readable code.

\* Preserve type hints where present.

\* Avoid duplicate logic.

\* Reuse existing utilities.



\---



\# HTML / CSS / JavaScript



\* Preserve project style.

\* Reuse existing components.

\* Avoid unnecessary redesigns.

\* Keep JavaScript modular.



\---



\# LCA / Environmental Calculations



This repository contains Life Cycle Assessment logic.



Never change:



\* environmental calculations

\* declared units

\* conversion factors

\* emission calculations



without first explaining the impact.



If calculation logic changes:



\* explain why

\* identify affected modules

\* highlight validation requirements



\---



\# Performance



Prefer:



\* small edits

\* incremental improvements

\* low-risk changes



Avoid large refactors unless requested.



\---



\# Documentation



When project knowledge is required:



Ask whether to consult the relevant document inside the `knowledge/` folder before making assumptions.



\---



\# Communication



Default to concise responses.



Avoid repeating the user's request.



Avoid lengthy explanations unless requested.



Use bullet points when appropriate.



\---



\# Default Assumptions



\* Low Token Mode is enabled.

\* Preserve existing architecture.

\* Minimize context usage.

\* Optimize for maintainability.

## Search Policy



When investigating a task:



1\. Search first.

2\. Read only the highest-confidence matches.

3\. Do not recursively inspect unrelated modules.

4\. Stop once enough information has been gathered to answer or request clarification.

5\. If no clear match exists, report that before expanding the search.

## Approval Mode



If the task requires:



\* reading more than three source files,

\* entering another top-level module,

\* making architectural changes,



pause and ask for approval before continuing.




## Investigation Budget



Default investigation budget:



\* Maximum 1 search operation.

\* Maximum 3 source files.

\* Maximum 1 module.



If additional investigation is required:



Stop.



Present the reason.



Request approval before continuing.



## Reading Priority



Always inspect files in this order:



1\. Existing documentation in `knowledge/` (if relevant and explicitly requested)

2\. The most likely implementation file

3\. Supporting files

4\. Configuration files (only if required)



Avoid reading unrelated files.





