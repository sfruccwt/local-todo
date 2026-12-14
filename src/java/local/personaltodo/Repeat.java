package local.personaltodo;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;

final class Repeat {
    private Repeat() {}

    static LocalDate next(LocalDate first, LocalDate from, int days) {
        if (!first.isBefore(from)) return first;
        long elapsed = ChronoUnit.DAYS.between(first, from);
        return from.plusDays((days - elapsed % days) % days);
    }
}
