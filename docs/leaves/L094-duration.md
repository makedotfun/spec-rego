# L094-duration

time.parse_duration_ns: OPA v1.23.0's parseExtendedDuration over Go's
time.ParseDuration, including OPA's d/w/y units rewritten to hours through
float64 before Go's parser runs, int64-nanosecond overflow as the
invalid-duration error, and Go's error words letter for letter.
