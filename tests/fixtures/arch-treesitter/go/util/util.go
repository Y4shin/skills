package util

import (
	"example.com/fixture/internal/secret"
	"example.com/fixture/pkg/cache/internal/store"
	"github.com/example/externalpkg"
)

func Helper() string {
	return secret.Token() + store.Name() + externalpkg.Value()
}

func shared() string {
	return "util"
}
