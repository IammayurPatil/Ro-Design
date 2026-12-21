RO DESIGN - INSTALLATION AND USER GUIDE
=======================================

RO Design calculates water analysis, scaling and an RO system design, and prints a report.
It runs completely on your own computer. Nothing is installed, nothing is sent over the internet.


WHAT YOU NEED
-------------
- A Windows 10 or Windows 11 computer (64-bit).
- A browser: Chrome, Edge or Firefox.
- About 250 MB of free disk space.
- No internet connection, no administrator rights, no Python and no other software.


START IT (every time)
---------------------
1. First time only: unzip the file you received. Right-click it, choose "Extract All...", and extract to a folder
   such as Documents\RO-Design. Do not run the program from inside the zip file.
2. Open the folder and double-click  "Start RO Design.bat".
3. A black window opens and, a moment later, your browser opens the program.
   If the browser does not open, type the address shown in the black window (usually  http://127.0.0.1:8010 )
   into your browser.
4. Leave the black window open while you work.

STOP IT
-------
Close the black window (or click in it and press Ctrl+C). The page in the browser then stops calculating.


HOW TO USE IT
-------------
Work through the tabs from left to right:

  Water Analysis  ->  Scaling  ->  Design System  ->  Dashboard  ->  Report

There is no Calculate button: every result updates by itself as soon as you change an input.

TRY IT FIRST WITH THE SAMPLE PROJECT
Click "Sample project" (next to "New", above the pages) to open a complete example: a brackish well water
(about 2,000 mg/L TDS, every ion filled in), pH adjustment with sulphuric acid, 75% recovery, 20 m3/h of permeate,
one pass with two stages (4 + 2 vessels x 6 elements of LX-8040-BW-HR) and pump efficiency switched on.
Every page is filled in, so you can look at each tab, change any value and watch the results follow, open the
"Specs" of a product, and download the PDF report. At 75% recovery the sample also shows the scaling warnings
(CaCO3/LSI, BaSO4, SrSO4), so you can see how warnings are reported.
Opening the sample replaces the current project, so save your own work first. Click "New" to start your own design.

1. Water Analysis: enter the ions of your feed water, the pH and the temperature.
2. Scaling: choose the recovery and see the scaling indices and warnings.
3. Design System: choose the number of passes and stages, the vessels, the elements per vessel and the product.
   Click "Specs" next to "Select product" to see the specification of the product (area, salt rejection,
   minimum salt rejection, boron rejection, flux).
   The "System configuration" picture is editable: click a highlighted field (feed temperature, feed TDS, permeate flow,
   recovery, the number of vessels x elements of a stage, the product of a stage) and type the new value.
   Use the zoom buttons (-, +, Fit) above the picture to make it smaller or larger; the size is remembered.
4. Dashboard: a summary of results and warnings.
5. Report: shows the full report, including the System configuration picture, and downloads it as a PDF (the PDF is password-protected; the password is given to you separately).


SAVE YOUR WORK - IMPORTANT
--------------------------
The program keeps your current project in the browser. That is convenient, but it is not a backup:
- it belongs to this browser on this computer,
- it belongs to the address (a different port number, for example :8011, shows an empty project),
- clearing the browser data deletes it.

So, regularly click  "Save project"  (below the blue header) and keep the file (it ends in .rodx).
Later, click  "Open project"  to continue where you stopped.
The .rodx file can only be opened with RO Design.


IF SOMETHING GOES WRONG
-----------------------
"Windows protected your PC" (blue window) the first time:
    The program is new to Windows and is not code-signed. Click "More info", then "Run anyway".

An antivirus program blocks or deletes the program:
    Programs packaged like this are sometimes flagged by mistake. Add the RO-Design folder to the antivirus
    exceptions, extract the zip again, and tell us if it keeps happening.

The browser shows "This site can't be reached" or the page says "Cannot reach the calculation server":
    The black window was closed. Start the program again with "Start RO Design.bat".

The black window says another program already uses the port:
    Nothing to do: the program picks the next free port and prints the address to use. Open that address.
    (Your last project appears only at the address where you saved it, so use "Open project".)

After you replaced the program with a newer version the page looks old or odd:
    Press Ctrl+F5 in the browser.

The black window shows "RO Design could not start":
    Send us a screenshot of the window.


UPDATING
--------
Delete the old folder, unzip the new version in its place. Project files (.rodx) you saved stay valid.


GOOD TO KNOW ABOUT THE RESULTS
------------------------------
- The Design System results for the seven LX-8040 elements (BW-HR, BW-FR, SW-LE, SW-HRLE, SW-XHR, SW-XHR Plus,
  SW-HR PLUS) are estimates worked out from the element performance sheet; treat them as provisional until they
  are confirmed against LX test data.
- The program listens on your own computer only (address 127.0.0.1). Other computers on your network cannot open it.

