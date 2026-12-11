# run this test from the repository root.
local({
  repository <- normalizePath(".", winslash = "/")
  processor <- file.path(repository, "scripts/get_target_data.R")
  mapping <- readr::read_csv(file.path(repository, "auxiliary-data/phu_region_mapping.csv"),
                            show_col_types = FALSE)
  sandbox <- tempfile("pho-processing-test-")
  dir.create(file.path(sandbox, "auxiliary-data"), recursive = TRUE)
  file.copy(file.path(repository, "auxiliary-data/phu_region_mapping.csv"),
            file.path(sandbox, "auxiliary-data/phu_region_mapping.csv"))
  original_directory <- getwd()
  on.exit(setwd(original_directory))
  setwd(sandbox)

  outcomes <- c("COVID-19 hospital bed occupancy (total)",
                "Influenza hospital bed occupancy (total)",
                "RSV hospital bed occupancy (total)",
                "Influenza hospital admissions")
  fixture <- expand.grid(phu = mapping$NAME_ENG, outcome = outcomes,
                         week = c("28NOV2026", "05DEC2026"),
                         stringsAsFactors = FALSE)
  fixture <- data.frame(
    "Public health unit" = fixture$phu,
    "Outcome" = fixture$outcome,
    "Respiratory season" = "2026-27",
    "Surveillance week" = ifelse(fixture$week == "05DEC2026", 48L, 47L),
    "Week end date" = fixture$week,
    "Number" = ifelse(fixture$outcome == "Influenza hospital admissions", 5,
                       rep(c(0, 1.4285714286, 2.7142857143), length.out = nrow(fixture))),
    check.names = FALSE
  )
  source_file <- "auxiliary-data/pho-outcomes.csv"
  target_directory <- "target-data/season_2026_2027"
  read_results <- function() lapply(
    c("hospitalization-data.csv", "influenza-admissions.csv", "influenza-admissions-status.csv"),
    function(name) readLines(file.path(target_directory, name))
  )
  process <- function(data) {
    readr::write_csv(data, source_file)
    sys.source(processor, envir = new.env())
  }

  # check the dashboard format.
  dashboard <- fixture
  dashboard$`Week end date` <- ifelse(dashboard$`Surveillance week` == 48L,
                                     "2026-12-05 00:00:00", "2026-11-28 00:00:00")
  dashboard$Number <- round(dashboard$Number)
  process(dashboard)
  expected <- read_results()

  # check the public csv format.
  published <- fixture
  published$`Public health unit`[published$`Public health unit` == "Grey Bruce Health Unit"] <-
    "Grey Bruce Public Health"
  published$`Public health unit`[published$`Public health unit` ==
    "Region of Waterloo Public Health and Emergency Services"] <-
    "Region of Waterloo Public Health and Paramedic Services"
  previous <- published
  previous$`Respiratory season` <- "2025-26"
  previous$`Week end date` <- "06SEP2025"
  previous$Number <- 99999
  process(rbind(previous, published))
  stopifnot(identical(read_results(), expected))
  weekly <- readr::read_csv(file.path(target_directory, "hospitalization-data.csv"),
                            show_col_types = FALSE)
  stopifnot(nrow(weekly) == 14L, length(unique(weekly$geo_value)) == 7L,
            max(weekly$time) == as.Date("2026-12-05"))

  # keep valid outputs when a phu is unknown.
  invalid <- published
  invalid$`Public health unit`[[1]] <- "Unknown PHU"
  error <- tryCatch({ process(invalid); NULL }, error = identity)
  stopifnot(inherits(error, "error"),
            grepl("absent from the mapping", conditionMessage(error)),
            identical(read_results(), expected))

  # keep old admissions when coverage is incomplete.
  incomplete <- published[-which(published$Outcome == "Influenza hospital admissions")[[1]], ]
  process(incomplete)
  actual <- read_results()
  stopifnot(identical(actual[[1]], expected[[1]]), identical(actual[[2]], expected[[2]]),
            any(grepl("unavailable", actual[[3]])))
  message("PASS: dashboard/public CSV equivalence, latest season, PHU aliases, dates, rounding, ",
          "invalid-PHU output preservation, and incomplete-admissions handling.")
})
